declare module "*.css";

interface CrewbaseDesktopBridge {
  isDesktop?: boolean;
  platform?: string;
}

interface Window {
  crewbaseDesktop?: CrewbaseDesktopBridge;
}
