export abstract class WorkspacePurgePort {
  abstract purgeUserAccountingData(userId: string): Promise<void>;
  abstract purgeUserAndTokens(userId: string): Promise<void>;
  abstract resetUserOnboarding(userId: string): Promise<void>;
}
