// What a laboratory is to the LABVERSE shell. The shell knows only this contract; everything electrical, mechanical or
// visual belongs to the lab. A lab is built and versioned on its own, so changes here must stay backward compatible:
// add optional members, never rename or remove one without raising API.
import type { ComponentType } from 'react';

/** raised only when an existing lab could no longer run on the shell */
export const API = 1;

/** the part of a saved project every lab shares; the rest is the lab's own and is never touched by the shell */
export interface ProjectRecord {
  /** format of the lab's part of the record */
  v: number;
  /** lab that wrote it; records from before labs were modules have none and belong to "electronics" */
  lab?: string; labv?: string;
  id: string; name: string; created: number; updated: number;
  mode?: string; exp?: string | null;
  progress?: { finished?: number | null; grade?: { score: number } | null };
  /** pictures and documents kept as blobs beside the record; copied with it */
  shots?: { id: string }[]; docs?: { id: string }[];
}

export interface EngineCheck { ok: boolean; ms: number; detail: string }
/** adapter between the shell and whatever computes the lab */
export interface LabEngine { name: string; version: string; /** run a small real problem with a known answer on this device */ selfTest(): Promise<EngineCheck> }

export interface EquipmentEntry { id: string; name: string; kind: string }
export interface ExperimentEntry { id: string; title: string; summary: string; minutes: number }
export interface LabEnvironment { name: string; views: { id: string; label: string }[] }
/** how things may be handled: shown to the user, and the lab enforces them */
export interface InteractionRule { action: string; touch: string; mouse: string }

export interface LabModule {
  api: number;
  id: string;
  engine: LabEngine;
  equipment: EquipmentEntry[];
  /** built-in library plus the worksheets the user added */
  experiments(): Promise<ExperimentEntry[]>;
  environment: LabEnvironment;
  interaction: InteractionRule[];
  projects: {
    /** record formats this version can open */
    reads: number[];
    create(o: { mode?: string; exp?: string | null }): Promise<ProjectRecord>;
    /** full record with defaults filled in; throws when the data does not belong to this lab */
    read(raw: unknown): ProjectRecord;
    /** the circuit as text for the solver */
    netlist?(raw: unknown): string;
  };
  pages: { Lab: ComponentType<{ id: string }>; Experiments: ComponentType; Equipment: ComponentType };
  /** the lab's own settings, shown under the shared ones */
  Settings?: ComponentType;
}

// ------------------------------------------------------------------ files of a lab
export interface LabFile { path: string; size: number; sha256: string; group: string }
/** manifest.json of one version of a lab */
export interface LabManifest {
  id: string; name: string; subject: string; description: string; version: string; date: string; notes: string[];
  api: number; /** versions of the shell it runs on, such as ">=1.1.0 <2.0.0" */ core: string;
  projectReads: number[]; projectWrites: number;
  entry: string; styles: string[]; cover: string;
  engine: string; equipment: string[]; experiments: number; environment: string;
  /** what the groups of files are for */
  groups: Record<string, string>;
  files: LabFile[]; size: number; /** size over a compressed connection */ transfer: number;
}
/** one line of labs/index.json; enough to describe a lab that is not on the device */
export type LabInfo = Omit<LabManifest, 'files'> & { manifest: string; sha256: string };
export interface Catalog { v: 1; labs: LabInfo[] }
/** release.json beside index.html */
export interface CoreRelease { version: string; date: string; notes: string[]; api: number; /** version of what the shell itself stores; an older shell is offered again only if it can read it */ records: number }
