import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Ingredient, Recipe, RecipeMeta, Step } from "../../shared/types";
import { LIMITS } from "../../shared/validation";
import { ApiError, forgetCached, getCached, request } from "../api";
import { clientId } from "../clientId";
import { DownIcon, PlusIcon, RemoveIcon, UpIcon } from "../components/Icons";
import { Reorderable } from "../components/Reorderable";
import { SaveStatusLine } from "../components/SaveStatusLine";
import { showToast } from "../components/Toast";
import { useInterval, useTitle } from "../hooks";
import { type EditResult, hasText, insertRow, moveRow, removeRow, rowText, updateRow, withStarterRow } from "../editorOps";
import { applyPending, type RowKind } from "../queueCore";
import { navigate, replaceUrlSilently } from "../router";
import { saveQueue } from "../saveQueue";

const STEP_NAMES = { 1: "Dish name", 2: "Ingredients", 3: "Steps" } as const;
const POLL_MS = 15_000;

type StepNumber = 1 | 2 | 3;

function emptyRecipe(id: string, name: string): Recipe {
  const now = Date.now();
  return {
    id,
    name,
    note: "",
    status: "draft",
    last_step: 1,
    created_at: now,
    updated_at: 0,
    updated_by: clientId(),
    ingredients: [],
    steps: [],
  };
}

function autoGrow(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
}

/** Fetches a recipe with this device's unsent edits laid over it. */
async function fetchRecipe(id: string): Promise<Recipe> {
  try {
    const { data } = await getCached<{ recipe: Recipe }>(`/api/recipes/${id}`);
    return applyPending(data.recipe, saveQueue.pending(id));
  } catch (err) {
    // A recipe started offline has not reached the server yet.
    const pending = saveQueue.pending(id);
    const create = pending.find((op) => op.type === "createRecipe");
    if (create && create.type === "createRecipe") return applyPending(emptyRecipe(id, create.body.name), pending);
    throw err;
  }
}

function firstFieldId(recipe: Recipe, step: number): string | null {
  if (step === 2) return recipe.ingredients[0] ? `ing-amount-${recipe.ingredients[0].id}` : null;
  if (step === 3) return recipe.steps[0] ? `step-text-${recipe.steps[0].id}` : null;
  return null;
}

interface Props {
  /** null while she is on the first screen of a brand-new recipe. */
  recipeId: string | null;
  step: StepNumber;
}

/** The three-step guided entry flow (FR-1 to FR-6, UX-1, UX-5, UX-6, UX-8). */
export function Editor({ recipeId, step }: Props) {
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [loadError, setLoadError] = useState<"missing" | "offline" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const knownUpdatedAt = useRef(0);
  const loadingId = useRef<string | null>(null);
  const lastStepSent = useRef<string | null>(null);
  const focusNext = useRef<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  // The newest recipe, for handlers that run later (Undo, the conflict poll).
  const latest = useRef<Recipe | null>(null);
  useLayoutEffect(() => {
    latest.current = recipe;
  });

  useTitle(recipe?.name ? `${recipe.name} · ${STEP_NAMES[step]}` : "Add a recipe");

  const apply = (result: EditResult | null) => {
    if (!result) return;
    latest.current = result.recipe;
    setRecipe(result.recipe);
    for (const op of result.ops) saveQueue.add(op);
  };

  // Load the recipe (or rebuild one started offline from the save queue).
  useEffect(() => {
    if (!recipeId || recipe?.id === recipeId || loadingId.current === recipeId) return;
    loadingId.current = recipeId;
    fetchRecipe(recipeId)
      .then((loaded) => {
        knownUpdatedAt.current = Math.max(knownUpdatedAt.current, loaded.updated_at);
        const starter = withStarterRow(loaded, step, () => crypto.randomUUID());
        if (starter) {
          for (const op of starter.ops) saveQueue.add(op);
          focusNext.current = firstFieldId(starter.recipe, step);
        }
        setRecipe(starter ? starter.recipe : loaded);
        setLoadError(null);
      })
      .catch((err: unknown) => setLoadError(err instanceof ApiError && err.kind === "rejected" ? "missing" : "offline"))
      .finally(() => {
        loadingId.current = null;
      });
  }, [recipeId, recipe?.id, step]);

  // Remember the step she is on, so a draft reopens there (FR-6).
  useEffect(() => {
    if (!recipe) return;
    const key = `${recipe.id}:${step}`;
    if (lastStepSent.current === key) return;
    lastStepSent.current = key;
    if (recipe.last_step !== step) saveQueue.add({ type: "patchRecipe", id: recipe.id, body: { last_step: step } });
  }, [recipe, step]);

  // Focus a row that was just added with Enter or an Add button (UX-5).
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    const el = document.getElementById(focusNext.current);
    if (el) {
      el.focus();
      focusNext.current = null;
    }
  });

  useEffect(() => {
    if (step === 1 && !recipeId) nameRef.current?.focus();
  }, [step, recipeId]);

  // Same recipe open on two devices: if another device saved since we loaded,
  // reload and say so (SRS 3.2). This device's own edits are sent first.
  useInterval(() => {
    if (!recipe || saveQueue.pending(recipe.id).length > 0) return;
    const id = recipe.id;
    request<{ meta: RecipeMeta }>("GET", `/api/recipes/${id}?fields=meta`)
      .then(async ({ meta }) => {
        const known = Math.max(knownUpdatedAt.current, saveQueue.lastServerTime(id) ?? 0);
        if (meta.updated_by === clientId() || meta.updated_at <= known) return;
        knownUpdatedAt.current = meta.updated_at;
        const fresh = await fetchRecipe(id);
        setRecipe(fresh);
        setNotice("Updated on another device");
        setTimeout(() => setNotice(null), 6000);
      })
      .catch(() => {
        // Offline or signed out: the status line already says so.
      });
  }, POLL_MS);

  /* ----- recipe fields ----- */

  const changeName = (name: string) => {
    if (!recipe) {
      // The draft is created with the first letter she types (FR-5).
      if (name.trim().length === 0) return;
      const id = crypto.randomUUID();
      setRecipe(emptyRecipe(id, name));
      saveQueue.add({ type: "createRecipe", id, body: { name } });
      replaceUrlSilently({ name: "edit", id, step: 1 });
      return;
    }
    setRecipe({ ...recipe, name });
    saveQueue.add({ type: "patchRecipe", id: recipe.id, body: { name } });
  };

  const changeNote = (note: string) => {
    if (!recipe) return;
    setRecipe({ ...recipe, note });
    saveQueue.add({ type: "patchRecipe", id: recipe.id, body: { note } });
  };

  /* ----- rows (ingredients and steps share the same logic) ----- */

  const addRow = (kind: RowKind, index: number, initial?: Record<string, string>) => {
    const current = latest.current;
    if (!current) return;
    const id = crypto.randomUUID();
    const result = insertRow(current, kind, index, id, initial);
    if (!result) {
      showToast(`A recipe can have up to ${LIMITS.rowsPerList} ${kind === "ingredient" ? "ingredients" : "steps"}.`);
      return;
    }
    focusNext.current = kind === "ingredient" ? `ing-amount-${id}` : `step-text-${id}`;
    apply(result);
  };

  const changeRow = (kind: RowKind, id: string, field: string, value: string) => {
    if (recipe) apply(updateRow(recipe, kind, id, field, value));
  };

  const deleteRow = (kind: RowKind, id: string) => {
    if (!recipe) return;
    const result = removeRow(recipe, kind, id);
    apply(result);
    if (result.removed && hasText(result.removed)) {
      const fields = rowText(result.removed);
      const index = result.index;
      showToast(kind === "ingredient" ? "Ingredient removed." : "Step removed.", {
        label: "Undo",
        run: () => addRow(kind, index, fields),
      });
    }
  };

  const reorder = (kind: RowKind, from: number, to: number) => {
    if (recipe) apply(moveRow(recipe, kind, from, to));
  };

  /* ----- navigation ----- */

  const goTo = (target: StepNumber) => {
    if (!recipe) return;
    const starter = withStarterRow(recipe, target, () => crypto.randomUUID());
    if (starter) {
      focusNext.current = firstFieldId(starter.recipe, target);
      apply(starter);
    }
    navigate({ name: "edit", id: recipe.id, step: target });
  };

  const finish = async () => {
    if (!recipe) return;
    setFinishing(true);
    if (recipe.status !== "finished") saveQueue.add({ type: "patchRecipe", id: recipe.id, body: { status: "finished" } });
    const sent = await saveQueue.flush();
    setFinishing(false);
    forgetCached("/api/recipes");
    if (sent) {
      navigate({ name: "view", id: recipe.id });
    } else {
      showToast("No connection right now. Your recipe is kept on this device and will be finished once you're back online.");
      navigate({ name: "home" });
    }
  };

  if (loadError) {
    return (
      <main className="screen">
        <h1>{loadError === "missing" ? "This recipe isn't here any more" : "Can't open this recipe right now"}</h1>
        <p>
          {loadError === "missing"
            ? "It may have been deleted. Look in Recently deleted on the home screen."
            : "Check the internet connection and try again."}
        </p>
        <button type="button" className="button button--primary" onClick={() => navigate({ name: "home" })}>
          Back to my recipes
        </button>
      </main>
    );
  }

  if (recipeId && !recipe) {
    return (
      <main className="screen">
        <p className="loading">Opening the recipe...</p>
      </main>
    );
  }

  const nameMissing = !recipe || recipe.name.trim().length === 0;

  return (
    <main className="screen editor">
      <header className="editor__header">
        <p className="progress" aria-label={`Step ${step} of 3: ${STEP_NAMES[step]}`}>
          <span className="progress__dots" aria-hidden="true">
            {[1, 2, 3].map((n) => (
              <span key={n} className={`progress__dot ${n <= step ? "is-on" : ""}`} />
            ))}
          </span>
          <span>
            Step {step} of 3: {STEP_NAMES[step]}
          </span>
        </p>
        {recipe && step > 1 && <p className="editor__dish">{recipe.name}</p>}
      </header>

      {step === 1 && (
        <section className="step-one">
          <label className="field">
            <span className="field__label">What is the dish called?</span>
            <input
              ref={nameRef}
              id="recipe-name"
              type="text"
              value={recipe?.name ?? ""}
              maxLength={LIMITS.recipeName}
              autoComplete="off"
              autoCapitalize="sentences"
              enterKeyHint="next"
              placeholder="For example: Canh chua"
              onChange={(e) => changeName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !nameMissing) goTo(2);
              }}
            />
          </label>
          <label className="field">
            <span className="field__label">A short note (optional)</span>
            <textarea
              value={recipe?.note ?? ""}
              maxLength={LIMITS.recipeNote}
              rows={2}
              disabled={!recipe}
              placeholder="For example: Ba made this every Tết"
              ref={autoGrow}
              onChange={(e) => {
                autoGrow(e.target);
                changeNote(e.target.value);
              }}
            />
          </label>
        </section>
      )}

      {step === 2 && recipe && (
        <section aria-labelledby="ingredients-heading">
          <h1 id="ingredients-heading" className="visually-hidden">
            Ingredients
          </h1>
          <p className="hint">Amounts can be anything, like "a handful" or "to taste". Press Enter for the next one.</p>
          <Reorderable
            className="rows"
            items={recipe.ingredients}
            getKey={(i) => i.id}
            handleLabel={(_, i) => `ingredient ${i + 1}`}
            onMove={(from, to) => reorder("ingredient", from, to)}
            renderItem={(ing, index, handle) => (
              <IngredientRow
                ingredient={ing}
                index={index}
                count={recipe.ingredients.length}
                handle={handle}
                onChange={(field, value) => changeRow("ingredient", ing.id, field, value)}
                onEnter={() => addRow("ingredient", index + 1)}
                onMove={(to) => reorder("ingredient", index, to)}
                onRemove={() => deleteRow("ingredient", ing.id)}
              />
            )}
          />
          <button type="button" className="button button--ghost add-row" onClick={() => addRow("ingredient", recipe.ingredients.length)}>
            <PlusIcon /> Add an ingredient
          </button>
        </section>
      )}

      {step === 3 && recipe && (
        <section aria-labelledby="steps-heading">
          <h1 id="steps-heading" className="visually-hidden">
            Steps
          </h1>
          <p className="hint">One step per box. Press Enter for the next step.</p>
          <Reorderable
            className="rows"
            items={recipe.steps}
            getKey={(s) => s.id}
            handleLabel={(_, i) => `step ${i + 1}`}
            onMove={(from, to) => reorder("step", from, to)}
            renderItem={(s, index, handle) => (
              <StepRow
                step={s}
                index={index}
                count={recipe.steps.length}
                handle={handle}
                onChange={(value) => changeRow("step", s.id, "text", value)}
                onEnter={() => addRow("step", index + 1)}
                onAddBelow={() => addRow("step", index + 1)}
                onMove={(to) => reorder("step", index, to)}
                onRemove={() => deleteRow("step", s.id)}
              />
            )}
          />
          <button type="button" className="button button--ghost add-row" onClick={() => addRow("step", recipe.steps.length)}>
            <PlusIcon /> Add a step
          </button>
        </section>
      )}

      <SaveStatusLine notice={notice} />

      <nav className="step-nav" aria-label="Recipe steps">
        <button
          type="button"
          className="button button--secondary"
          onClick={() => (step === 1 ? navigate({ name: "home" }) : goTo((step - 1) as StepNumber))}
        >
          {step === 1 ? "Back to my recipes" : step === 2 ? "Back: dish name" : "Back: ingredients"}
        </button>
        {step < 3 ? (
          <button
            type="button"
            className="button button--primary"
            disabled={nameMissing}
            aria-describedby={nameMissing ? "name-hint" : undefined}
            onClick={() => goTo((step + 1) as StepNumber)}
          >
            {step === 1 ? "Next: ingredients" : "Next: steps"}
          </button>
        ) : (
          <button type="button" className="button button--primary" disabled={nameMissing || finishing} onClick={() => void finish()}>
            {recipe?.status === "finished" ? "Done editing" : "Finish recipe"}
          </button>
        )}
      </nav>
      {nameMissing && (
        <p id="name-hint" className="hint hint--center">
          Give the dish a name first
        </p>
      )}
    </main>
  );
}

interface RowControlsProps {
  index: number;
  count: number;
  label: string;
  onMove: (to: number) => void;
  onRemove: () => void;
  extra?: ReactNode;
}

function RowControls({ index, count, label, onMove, onRemove, extra }: RowControlsProps) {
  return (
    <div className="row-controls">
      <button type="button" className="icon-button" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
        <UpIcon />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label={`Move ${label} down`}
        disabled={index === count - 1}
        onClick={() => onMove(index + 1)}
      >
        <DownIcon />
      </button>
      {extra}
      <button type="button" className="icon-button icon-button--remove" aria-label={`Remove ${label}`} onClick={onRemove}>
        <RemoveIcon />
      </button>
    </div>
  );
}

interface IngredientRowProps {
  ingredient: Ingredient;
  index: number;
  count: number;
  handle: ReactNode;
  onChange: (field: "amount" | "name" | "note", value: string) => void;
  onEnter: () => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}

function IngredientRow({ ingredient, index, count, handle, onChange, onEnter, onMove, onRemove }: IngredientRowProps) {
  const label = `ingredient ${index + 1}`;
  const enterNext = (e: KeyboardEvent<HTMLInputElement>, next?: string) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (next) document.getElementById(next)?.focus();
    else onEnter();
  };
  const needsName = ingredient.name.trim() === "" && (ingredient.amount.trim() !== "" || ingredient.note.trim() !== "");
  return (
    <div className="row-card">
      <div className="row-card__top">
        {handle}
        <div className="ingredient-fields">
          <label className="field field--amount">
            <span className="field__label field__label--small">Amount</span>
            <input
              id={`ing-amount-${ingredient.id}`}
              type="text"
              value={ingredient.amount}
              maxLength={LIMITS.ingredientField}
              enterKeyHint="next"
              placeholder="2 cups"
              onChange={(e) => onChange("amount", e.target.value)}
              onKeyDown={(e) => enterNext(e, `ing-name-${ingredient.id}`)}
            />
          </label>
          <label className="field field--name">
            <span className="field__label field__label--small">Ingredient</span>
            <input
              id={`ing-name-${ingredient.id}`}
              type="text"
              value={ingredient.name}
              maxLength={LIMITS.ingredientField}
              enterKeyHint="next"
              placeholder="rice"
              aria-invalid={needsName || undefined}
              onChange={(e) => onChange("name", e.target.value)}
              onKeyDown={(e) => enterNext(e)}
            />
          </label>
        </div>
      </div>
      <label className="field field--note">
        <span className="visually-hidden">Note for {label}</span>
        <input
          type="text"
          value={ingredient.note}
          maxLength={LIMITS.ingredientField}
          enterKeyHint="next"
          placeholder="Note (optional), like 'Ba's favorite brand'"
          onChange={(e) => onChange("note", e.target.value)}
          onKeyDown={(e) => enterNext(e)}
        />
      </label>
      {needsName && <p className="hint hint--warn">Add the ingredient's name</p>}
      <RowControls index={index} count={count} label={label} onMove={onMove} onRemove={onRemove} />
    </div>
  );
}

interface StepRowProps {
  step: Step;
  index: number;
  count: number;
  handle: ReactNode;
  onChange: (value: string) => void;
  onEnter: () => void;
  onAddBelow: () => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}

function StepRow({ step, index, count, handle, onChange, onEnter, onAddBelow, onMove, onRemove }: StepRowProps) {
  const label = `step ${index + 1}`;
  return (
    <div className="row-card">
      <div className="row-card__top">
        {handle}
        <label className="field field--step">
          <span className="field__label">Step {index + 1}</span>
          <textarea
            id={`step-text-${step.id}`}
            value={step.text}
            maxLength={LIMITS.stepText}
            rows={2}
            enterKeyHint="next"
            ref={autoGrow}
            onChange={(e) => {
              autoGrow(e.target);
              onChange(e.target.value);
            }}
            onKeyDown={(e) => {
              // Enter starts the next step; Shift+Enter keeps a line break inside this one.
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onEnter();
              }
            }}
          />
        </label>
      </div>
      <RowControls
        index={index}
        count={count}
        label={label}
        onMove={onMove}
        onRemove={onRemove}
        extra={
          <button type="button" className="icon-button" aria-label={`Add a step after ${label}`} onClick={onAddBelow}>
            <PlusIcon />
          </button>
        }
      />
    </div>
  );
}
