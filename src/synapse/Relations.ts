/** Direction and meaning belong to Synapse, not the generic Meta graph. */
export const RELATIONS = Object.freeze({
  uses: "uses",
  created: "created",
  produces: "produces",
  references: "references",
  belongsTo: "belongs_to",
  derivedFrom: "derived_from",
  dependsOn: "depends_on",
  workflowFlow: "workflow-flow",
} as const);
/** A changed source may impact downstream dependents along these edge directions. */
export const IMPACT_DIRECTIONS = Object.freeze([
  { relation: RELATIONS.produces, direction: "outgoing" as const },
  { relation: RELATIONS.created, direction: "outgoing" as const },
  { relation: RELATIONS.derivedFrom, direction: "incoming" as const },
  { relation: RELATIONS.dependsOn, direction: "incoming" as const },
  { relation: RELATIONS.uses, direction: "incoming" as const },
  { relation: RELATIONS.workflowFlow, direction: "outgoing" as const },
]);
export const LINEAGE_DIRECTIONS = Object.freeze([
  { relation: RELATIONS.produces, direction: "incoming" as const },
  { relation: RELATIONS.created, direction: "incoming" as const },
  { relation: RELATIONS.derivedFrom, direction: "outgoing" as const },
  { relation: RELATIONS.dependsOn, direction: "outgoing" as const },
  { relation: RELATIONS.uses, direction: "outgoing" as const },
  { relation: RELATIONS.workflowFlow, direction: "incoming" as const },
]);
