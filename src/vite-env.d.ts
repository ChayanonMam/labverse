/// <reference types="vite/client" />
declare const __APP_VERSION__: string;
declare const __UPDATE_REPO__: string;
/** labs straight from their source while developing; null in a build, where they are separate downloads */
declare module 'virtual:labs' { const labs: { info: unknown[]; load: Record<string, () => Promise<{ default: unknown }>> } | null; export default labs; }
