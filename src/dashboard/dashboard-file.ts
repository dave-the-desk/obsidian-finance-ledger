import { TFile, type Vault } from "obsidian";
import { DASHBOARD_PATH } from "../constants";

export class DashboardFile {
  constructor(private readonly vault: Vault) {}

  async write(markdown: string): Promise<TFile> {
    const existing = this.vault.getAbstractFileByPath(DASHBOARD_PATH);
    if (existing instanceof TFile) {
      await this.vault.modify(existing, markdown);
      return existing;
    }
    if (existing !== null)
      throw new Error(`${DASHBOARD_PATH} exists but is not a Markdown file.`);
    return this.vault.create(DASHBOARD_PATH, markdown);
  }
}
