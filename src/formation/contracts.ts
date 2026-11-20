import type { JsonValue } from "../meta/Contract.js";
import type { AccessContext } from "../meta/Policy.js";
import type { ResourceRef } from "../meta/Resource.js";
import type { Unit } from "../meta/Unit.js";

/** One edit format for trusted UI and agent hosts. Actor identity is NOT user input. */
export interface FormationIntent {
  readonly targetUnitId: string;
  readonly kind: string;
  readonly expectedRevision: number;
  readonly input: JsonValue;
}

export interface FormationObservation {
  readonly targetUnitId: string;
  readonly owner: string;
  readonly resource: ResourceRef;
  readonly unit: Unit;
}

export interface FormationPreview {
  readonly revision: number;
  readonly summary?: JsonValue;
}

export interface FormationPlan {
  readonly intent: FormationIntent;
  readonly owner: string;
  readonly summary?: JsonValue;
}

export interface FormationResult {
  readonly revision: number;
  readonly output?: JsonValue;
}

export interface FormationEvent {
  readonly targetUnitId: string;
  readonly owner: string;
  readonly kind: string;
  readonly revision: number;
}

/** The real owner prepares and persists its own changes; Formation owns neither bytes nor state. */
export interface FormationOwner {
  readonly owner: string;
  preview(intent: FormationIntent, actor: AccessContext): FormationPreview | Promise<FormationPreview>;
  commit(intent: FormationIntent, actor: AccessContext): FormationResult | Promise<FormationResult>;
}

export type FormationListener = (event: FormationEvent) => void;
