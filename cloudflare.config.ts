import {bindings,defineConfig,exports,triggers} from 'cf/config';
import * as entrypoint from './worker/index.mjs' with {type:'cf-worker'};
const id=process.env.QLESS_DATABASE_ID||'00000000-0000-4000-8000-000000000000';
if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw Error('Invalid D1 database ID');
export default defineConfig({
 worker:{
  name:'no-q',compatibilityDate:'2026-06-01',entrypoint,
  workersDev:false,previewUrls:false,
  observability:{enabled:true,logs:{enabled:true,invocationLogs:false},traces:{enabled:false}},
  triggers:[triggers.scheduled({schedule:'43 4 * * *'})],
  assets:{htmlHandling:'none',runWorkerFirst:['/','/index.html','/api/*']},
  exports:{Room:exports.durableObject({storage:'sqlite'})},
  env:{DB:bindings.d1({id}),ASSETS:bindings.assets(),
   PLAY_LIMIT:bindings.rateLimit({namespace:'2422',simple:{limit:60,period:60}}),
   CREATE_LIMIT:bindings.rateLimit({namespace:'2421',simple:{limit:12,period:60}})}
 }
});
