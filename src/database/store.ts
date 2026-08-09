import type { DataAdapter } from "obsidian";

export interface BinaryStore {
  exists(path: string): Promise<boolean>;
  readBinary(path: string): Promise<ArrayBuffer>;
  writeBinary(path: string, data: ArrayBuffer): Promise<void>;
  remove(path: string): Promise<void>;
}

export class ObsidianBinaryStore implements BinaryStore {
  constructor(private readonly adapter: DataAdapter) {}

  exists(path: string): Promise<boolean> {
    return this.adapter.exists(path);
  }

  readBinary(path: string): Promise<ArrayBuffer> {
    return this.adapter.readBinary(path);
  }

  writeBinary(path: string, data: ArrayBuffer): Promise<void> {
    return this.adapter.writeBinary(path, data);
  }

  remove(path: string): Promise<void> {
    return this.adapter.remove(path);
  }
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return Uint8Array.from(bytes).buffer;
}
