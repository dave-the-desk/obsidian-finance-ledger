export interface RuntimePlatform {
  readonly ios: boolean;
  readonly mobile: boolean;
}

export function canWriteFinancialDatabase(platform: RuntimePlatform): boolean {
  return platform.ios && platform.mobile;
}
