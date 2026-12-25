declare module "*.css";

interface CrewbaseDesktopBridge {
  isDesktop?: boolean;
  platform?: string;
  /** Desktop only: opens the system folder picker. Resolves to null if cancelled. */
  pickFolder?: () => Promise<string | null>;
}

interface Window {
  crewbaseDesktop?: CrewbaseDesktopBridge;
}
