export class SubmissionGate {
  private active = false;

  get isActive(): boolean {
    return this.active;
  }

  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.active) throw new Error("This deposit is already being saved.");
    this.active = true;
    try {
      return await operation();
    } finally {
      this.active = false;
    }
  }
}
