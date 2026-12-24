import type { Env } from '../config/env.js';

export const JOIN_PATH = 'join';

// After the #, the code stays on the phone: no server ever writes it down.
export const joinLink = (env: Env, code: string): string | null =>
  env.PUBLIC_URL ? new URL(`/api/v2/${JOIN_PATH}#${code}`, env.PUBLIC_URL).href : null;

const words = {
  fr: {
    title: 'Bienvenue dans l’équipe !',
    open: 'Ouvrir Braidsbook Pro',
    code: 'Rien ne s’ouvre ? Installez Braidsbook Pro, puis tapez ce code :',
  },
  en: {
    title: 'Welcome to the team!',
    open: 'Open Braidsbook Pro',
    code: 'Nothing opens? Install Braidsbook Pro, then type this code:',
  },
};

// Mail programs only open web addresses, so this page passes the code on to the app.
export function joinPage(language: keyof typeof words): string {
  const text = words[language];
  return `<!DOCTYPE html><html lang="${language}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><meta name="robots" content="noindex">
<title>Braidsbook</title><style>
body{margin:0;padding:48px 24px;background:#fff;color:#141414;font:16px/24px Helvetica,Arial,sans-serif;text-align:center}
h1{font-size:26px;line-height:32px;margin:0 0 32px}
a{display:block;max-width:360px;margin:0 auto 32px;padding:16px;border-radius:32px;background:#a55f21;color:#fff;font-weight:bold;text-decoration:none}
strong{display:block;margin-top:12px;font-size:28px;line-height:36px;letter-spacing:4px}
</style></head><body><h1>${text.title}</h1><a id="open" href="braidsbookpro://open/join/invitation">${text.open}</a>
<p>${text.code}<strong id="code"></strong></p><script>
var code=location.hash.replace(/[^A-Za-z0-9]/g,'').slice(0,8);
document.getElementById('open').href+='#'+code;
document.getElementById('code').textContent=code.slice(0,4)+'-'+code.slice(4);
</script></body></html>`;
}
