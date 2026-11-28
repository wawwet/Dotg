export interface GraphPort {
  readonly id: string;
  readonly type: string;
  readonly multiple?: boolean;
}
export interface ResourcePorts {
  readonly inputs: readonly GraphPort[];
  readonly outputs: readonly GraphPort[];
}
