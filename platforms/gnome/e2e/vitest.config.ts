import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['platforms/gnome/e2e/tests/*.e2e.test.ts'],
        // The hooks build a container image and boot a Shell.
        hookTimeout: 600_000,
        testTimeout: 90_000,
        fileParallelism: false,
    },
});
