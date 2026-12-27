import {cloudflare} from '@cloudflare/vite-plugin';
import {defineConfig} from 'vite';
export default defineConfig({
 plugins:[cloudflare()],publicDir:'.noq/public',
 build:{outDir:'.cloudflare/build',emptyOutDir:false,rollupOptions:{input:'.noq/client.js'}}
});
