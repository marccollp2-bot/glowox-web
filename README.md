# Glowox – web de chollos de belleza

Web estática (GitHub Pages) con los chollos de belleza que publica el canal de Telegram
[@chollo_cosmetics](https://t.me/chollo_cosmetics): https://marccollp2-bot.github.io/glowox-web/

- `tools/build.mjs`: generador sin dependencias (Node 20). Lee `data/runs.json` del bot (repo privado
  `glowox-cosmetica`), suma los chollos nuevos al archivo `site/data/chollos.json` (nunca se borra) y rehace
  portada, una página por chollo, categorías (maquillaje, skincare, cabello, uñas, perfumes), `sitemap.xml`,
  `robots.txt` y la clave de IndexNow.
- `.github/workflows/update.yml`: cada 30 min (y a mano) regenera; si algo cambia, lo guarda, despliega Pages
  y avisa a IndexNow. Lee el bot con una clave de despliegue de solo lectura (`BOT_REPO_KEY`). No toca el bot.
- Solo enlaces de afiliado nuestros (`s.click.aliexpress.com` de nuestra API; Amazon con nuestro tag).
- Chollos de más de 2 días: siguen con su página, marcados "Puede haber caducado".

Probar en local: `node tools/build.mjs <carpeta data del bot> site`
