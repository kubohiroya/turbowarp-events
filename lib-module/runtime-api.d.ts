import type { ExtensionHost } from '@kubohiroya/turbowarp-runtime-adapter/extension';
export type { ExtensionModuleMetadata, ScratchTranslate, TurboWarpExtension } from '@kubohiroya/turbowarp-runtime-adapter/extension';
export interface ScratchApi extends ExtensionHost {
    vm?: {
        runtime: import('./vm-hats.js').EventVM;
        editingTarget?: {
            id: string;
        };
    };
}
