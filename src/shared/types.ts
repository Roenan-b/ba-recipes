export type RecipeStatus = "draft" | "finished";

export interface Ingredient {
  id: string;
  position: number;
  amount: string;
  name: string;
  note: string;
}

export interface Step {
  id: string;
  position: number;
  text: string;
}

export interface RecipeSummary {
  id: string;
  name: string;
  note: string;
  status: RecipeStatus;
  last_step: number;
  created_at: number;
  updated_at: number;
}

export interface Recipe extends RecipeSummary {
  updated_by: string;
  ingredients: Ingredient[];
  steps: Step[];
}

export interface DeletedRecipe {
  id: string;
  name: string;
  status: RecipeStatus;
  deleted_at: number;
}

export interface RecipeList {
  drafts: RecipeSummary[];
  recipes: RecipeSummary[];
}

export interface RecipeMeta {
  id: string;
  updated_at: number;
  updated_by: string;
}

export interface ExportedRecipe extends RecipeSummary {
  ingredients: Ingredient[];
  steps: Step[];
}

export interface ExportFile {
  format: "ba-recipes-export";
  version: 1;
  exported_at: string;
  recipes: ExportedRecipe[];
}

/** Error codes returned by the API as { error: code }. The UI maps them to plain words. */
export type ApiErrorCode =
  | "bad_request"
  | "not_signed_in"
  | "wrong_passphrase"
  | "locked_out"
  | "forbidden"
  | "not_found"
  | "method_not_allowed"
  | "too_many_rows"
  | "payload_too_large"
  | "unsupported_media_type"
  | "conflict"
  | "quota"
  | "unavailable"
  | "not_configured"
  | "link_expired";

/** The signed-in person, as GET /api/session returns it. */
export interface SessionUser {
  id: number;
  name: string;
  is_owner: boolean;
}

/** A person in the recipe book, as the owner's People screen shows it. */
export interface Person {
  id: number;
  name: string;
  is_owner: boolean;
  created_at: number;
  /** Phones and computers currently signed in. */
  devices: number;
}

export interface SignInLink {
  person_id: number;
  /** Secret for the link's #fragment. The app builds the full address. */
  token: string;
  expires_at: number;
}
