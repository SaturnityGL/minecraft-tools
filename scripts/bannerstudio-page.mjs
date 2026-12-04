import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = '2.0.4';

function listModules(dir, urlBase) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listModules(full, urlBase + '/' + name));
    else if (name.endsWith('.js')) out.push(urlBase + '/' + name);
  }
  return out;
}

const imports = {};
for (const base of [['js', '/assets/bannerstudio/js'], ['vendor', '/assets/bannerstudio/vendor']]) {
  for (const url of listModules(join(root, 'assets', 'bannerstudio', base[0]), base[1])) imports[url] = url + '?v=' + VERSION;
}
delete imports['/assets/bannerstudio/js/app.js'];
const importMap = JSON.stringify({ imports }, null, 2);
const source = readFileSync(join(root, 'banner-studio', 'index.html'), 'utf8');

function grab(re, label) {
  const m = source.match(re);
  if (!m) throw new Error('banner-studio/index.html is missing ' + label);
  return m[0];
}

const header = grab(/<header class="site-header">[\s\S]*?<\/header>/, 'the site header');
const footer = grab(/<footer class="site-footer">[\s\S]*?<\/footer>/, 'the site footer');
const fonts = grab(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2[^>]*>/, 'the Google Fonts link');

const title = 'Banner Studio 2 Preview: Animated Minecraft and Discord Banners';
const description = 'Preview of the next Banner Studio: a timeline editor for animated Minecraft and Discord server banners.';

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: 'BlockForge Banner Studio',
  description,
  applicationCategory: 'DesignApplication',
  operatingSystem: 'Any (web browser)',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
};

const page = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex">
  <title>${title}</title>
  <meta name="description" content="${description}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:site_name" content="BlockForge">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${title}">
  <meta name="twitter:description" content="${description}">

  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <link rel="manifest" href="/site.webmanifest">

  <script src="/assets/js/consent.js?v=2" defer></script>
  <link rel="stylesheet" href="/assets/css/site.css?v=2026-06-26b">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  ${fonts}
  <link rel="preload" href="/assets/bannerstudio/fonts/minecraft.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/assets/bannerstudio/css/bannerstudio.css?v=${VERSION}">

  <script type="importmap">
${importMap}
  </script>

  <script type="application/ld+json">
${JSON.stringify(jsonLd, null, 2)}
  </script>
</head>
<body>

${header}

<main class="bs-main">
  <div id="bs-app" class="bs-app"></div>
  <noscript><p class="bs-noscript">Banner Studio needs JavaScript to run.</p></noscript>
</main>

${footer}

<script type="module">
import boot from '/assets/bannerstudio/js/app.js?v=${VERSION}';
boot(document.getElementById('bs-app'), { site: 'blockforge' });
</script>

</body>
</html>
`;

mkdirSync(join(root, 'banner-studio-next'), { recursive: true });
writeFileSync(join(root, 'banner-studio-next', 'index.html'), page);
console.log('wrote banner-studio-next/index.html (' + page.length + ' bytes)');
