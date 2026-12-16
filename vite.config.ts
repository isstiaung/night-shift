import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the build works at a domain root or in a sub-folder
  // (GitHub Pages project sites, for example) without reconfiguring.
  base: './',
  plugins: [],
  build: {
    chunkSizeWarningLimit: 1500,
    // The licences of the libraries bundled into the game (MapLibre and its parts), which their
    // terms ask to ship with the built code. Linked from Credits.
    license: { fileName: 'licenses.txt' },
  },
});
