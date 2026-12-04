import {build} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
const defaults=JSON.parse(await readFile(new URL('../config/public.json',import.meta.url),'utf8'));
const config={url:process.env.SUPABASE_URL||defaults.url,publishableKey:process.env.SUPABASE_PUBLISHABLE_KEY||defaults.publishableKey,ownerEmail:process.env.CALENDAR_OWNER_EMAIL||defaults.ownerEmail||'',enabled:process.env.CALENDAR_SYNC_ENABLED!=='false'};
if(!config.url?.startsWith('https://')||!config.publishableKey?.startsWith('sb_publishable_'))throw new Error('Expected a Supabase URL and modern publishable key.');
await mkdir('dist/vendor',{recursive:true});
await build({entryPoints:['src/supabase-client.js'],outfile:'dist/vendor/supabase.js',bundle:true,minify:true,format:'esm',platform:'browser',target:'es2022',legalComments:'eof'});
await writeFile('dist/cloud-config.js',`// Public browser configuration. Never place service-role or secret keys here.\nexport default ${JSON.stringify(config)};\n`);
