import { type FormEvent, useEffect, useState } from "react";
import type { Person, SessionUser, SignInLink } from "../../shared/types";
import { LIMITS } from "../../shared/validation";
import { ApiError, request } from "../api";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Link } from "../components/Link";
import { ShareLink } from "../components/ShareLink";
import { showToast } from "../components/Toast";
import { useTitle } from "../hooks";

function problem(err: unknown): string {
  if (err instanceof ApiError && err.kind === "offline") return "No internet connection. Connect and try again.";
  if (err instanceof ApiError && err.body.reason === "too_many_people") {
    return `The book has room for ${LIMITS.people} people, and that's everyone.`;
  }
  if (err instanceof ApiError && err.code === "bad_request") return "Type a name first (up to 60 letters).";
  return "Something went wrong on our side. Please try again in a minute.";
}

function devicesText(count: number): string {
  if (count === 0) return "Not signed in anywhere yet";
  return `Signed in on ${count} ${count === 1 ? "phone or computer" : "phones or computers"}`;
}

/** The owner's screen: add people and send each one a sign-in link. */
export function People({ user }: { user: SessionUser }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<Record<number, SignInLink>>({});
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const [signingOut, setSigningOut] = useState<Person | null>(null);
  useTitle("People");

  useEffect(() => {
    let cancelled = false;
    request<{ people: Person[] }>("GET", "/api/people")
      .then(({ people: list }) => !cancelled && setPeople(list))
      .catch((err: unknown) => !cancelled && setError(problem(err)));
    return () => {
      cancelled = true;
    };
  }, []);

  const makeLink = async (personId: number) => {
    setError(null);
    try {
      const link = await request<SignInLink>("POST", "/api/sign-in-links", { person_id: personId });
      setLinks((current) => ({ ...current, [personId]: link }));
    } catch (err) {
      setError(problem(err));
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) {
      setError("Type a name first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { person } = await request<{ person: Person }>("POST", "/api/people", { name });
      setNewName("");
      setPeople((current) => [...(current ?? []), person]);
      await makeLink(person.id);
    } catch (err) {
      setError(problem(err));
    } finally {
      setBusy(false);
    }
  };

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    if (!renaming) return;
    const name = renaming.name.trim();
    if (!name) {
      setError("Type a name first.");
      return;
    }
    setError(null);
    try {
      await request("PATCH", `/api/people/${renaming.id}`, { name });
      setPeople((current) => (current ?? []).map((p) => (p.id === renaming.id ? { ...p, name } : p)));
      setRenaming(null);
    } catch (err) {
      setError(problem(err));
    }
  };

  const signOutEverywhere = async (person: Person) => {
    setSigningOut(null);
    setError(null);
    try {
      await request("DELETE", `/api/people/${person.id}/sessions`);
      setPeople((current) => (current ?? []).map((p) => (p.id === person.id ? { ...p, devices: 0 } : p)));
      setLinks((current) => Object.fromEntries(Object.entries(current).filter(([id]) => Number(id) !== person.id)));
      showToast(`${person.name} is signed out everywhere. Their recipes are safe.`);
    } catch (err) {
      setError(problem(err));
    }
  };

  return (
    <main className="screen people">
      <Link to={{ name: "home" }} className="back-link">
        ‹ All recipes
      </Link>
      <h1>People</h1>
      <p>
        Each person gets their own recipes. Add someone, then send them their sign-in link by text or email. They open it on
        their phone and start adding recipes. Nobody else sees them, including you.
      </p>

      <form className="people__add" onSubmit={(e) => void add(e)} noValidate>
        <label className="field">
          <span className="field__label">Add a person</span>
          <input
            type="text"
            value={newName}
            maxLength={LIMITS.personName}
            placeholder="Their name, for example Madison"
            autoComplete="off"
            onChange={(e) => setNewName(e.target.value)}
          />
        </label>
        <button type="submit" className="button button--primary button--wide" disabled={busy}>
          {busy ? "Adding..." : "Add and make a sign-in link"}
        </button>
      </form>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!people && !error && <p className="loading">Loading...</p>}

      {people && (
        <ul className="people__list">
          {people.map((person) => (
            <li key={person.id} className="person">
              {renaming?.id === person.id ? (
                <form onSubmit={(e) => void rename(e)} noValidate className="person__rename">
                  <label className="field">
                    <span className="field__label field__label--small">New name</span>
                    <input
                      type="text"
                      value={renaming.name}
                      maxLength={LIMITS.personName}
                      autoFocus
                      onChange={(e) => setRenaming({ id: person.id, name: e.target.value })}
                    />
                  </label>
                  <div className="share-link__actions">
                    <button type="submit" className="button button--primary">
                      Save name
                    </button>
                    <button type="button" className="button button--secondary" onClick={() => setRenaming(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <p className="person__name">
                    {person.name}
                    {person.id === user.id && <span className="person__you"> (you)</span>}
                  </p>
                  <p className="hint">{devicesText(person.devices)}</p>
                  <div className="person__actions">
                    <button type="button" className="button button--secondary" onClick={() => void makeLink(person.id)}>
                      {links[person.id] ? "Make a new link" : "Make a sign-in link"}
                    </button>
                    <button
                      type="button"
                      className="button button--secondary"
                      onClick={() => setRenaming({ id: person.id, name: person.name })}
                    >
                      Rename
                    </button>
                    {person.id !== user.id && person.devices > 0 && (
                      <button type="button" className="button button--danger-quiet" onClick={() => setSigningOut(person)}>
                        Sign out everywhere
                      </button>
                    )}
                  </div>
                </>
              )}
              {links[person.id] && <ShareLink link={links[person.id] as SignInLink} forName={person.name} />}
            </li>
          ))}
        </ul>
      )}

      {signingOut && (
        <ConfirmDialog
          title={`Sign ${signingOut.name} out everywhere?`}
          body={`Use this if ${signingOut.name} lost a phone. Their recipes stay safe. They need a new sign-in link to get back in.`}
          confirmLabel="Sign out everywhere"
          cancelLabel="Cancel"
          danger
          onConfirm={() => void signOutEverywhere(signingOut)}
          onCancel={() => setSigningOut(null)}
        />
      )}
    </main>
  );
}
