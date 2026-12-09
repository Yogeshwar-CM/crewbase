import { EventEmitter } from "node:events";
import type { BusEvent } from "./types.js";

export class Bus {
  private emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(0);
  }

  emit(event: BusEvent): void {
    this.emitter.emit("event", event);
  }

  on(listener: (event: BusEvent) => void): () => void {
    this.emitter.on("event", listener);
    return () => this.emitter.off("event", listener);
  }
}
