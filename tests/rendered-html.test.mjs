import assert from 'node:assert/strict';
import test from 'node:test';
import { access, readFile, readdir, stat } from 'node:fs/promises';

const output = new URL('../dist/client/', import.meta.url);
const readOutput = (path) => readFile(new URL(path, output), 'utf8');

test('serves the complete page and sends all enquiries to the correct WhatsApp recipient', async () => {
  const html = await readOutput('spearfishing.html');
  assert.match(html, /<title>Bali Monster/);
  assert.match(html, /rel="canonical" href="https:\/\/balimonster.com/);
  assert.match(html, /SPEARFISHING/);
  assert.match(html, /Dogtooth Tuna/);
  const links = [...html.matchAll(/<a\b[^>]*href="(https:\/\/wa\.me\/[^"]+)"/g)].map(match => new URL(match[1].replaceAll('&amp;', '&').replaceAll('&#x27;', "'")));
  assert.ok(links.length >= 8, 'booking links render without needing client JavaScript');
  for (const link of links) {
    assert.equal(link.pathname, '/15127679350');
    const message = link.searchParams.get('text');
    assert.match(message, /^Hi Bali Monster!/);
    assert.match(message, /Preferred dates:/);
    assert.match(message, /Number of people:/);
    assert.match(message, /Experience level:/);
  }
  for (const interest of ['spearfishing for dogtooth tuna', 'blue water drifting', 'reef hunting', 'a boat charter']) {
    assert.ok(links.some(link => link.searchParams.get('text').includes(interest)), interest);
  }
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton|Starter Project|balimonsterspearfishing\.com|txt\.wedding/);
});

test('exports a real 404 page so Pages does not fall back to the homepage', async () => {
  const html = await readOutput('404.html');
  assert.match(html, /404/);
  assert.doesNotMatch(html, /SPEARFISHING/);
});

test('exports all referenced assets and domain discovery files', async () => {
  for (const file of ['index.html', 'charters.html', 'spearfishing.html', 'gallery.html', 'missions.html', 'review/charter-home.html', 'snorkeling.html', 'spearfishing/learn.html', 'blog/spearfishing-in-indonesia.html', '404.html']) {
    const html = await readOutput(file);
    const assets = [...html.matchAll(/(?:src|poster)="(\/[^"#?]+)"/g)].map(match => match[1]);
    assets.push(...[...html.matchAll(/href="(\/_next\/[^"]+)"/g)].map(match => match[1]));
    assert.ok(assets.some(path => path.endsWith('.css')));
    for (const [, set] of html.matchAll(/srcSet="([^"]+)"/gi)) {
      for (const candidate of set.split(',')) assets.push(candidate.trim().split(/\s+/)[0]);
    }
    for (const path of assets) {
      await access(new URL(`.${path}`, output));
      if (path.endsWith('.css')) {
        const css = await readOutput(`.${path}`);
        for (const [, asset] of css.matchAll(/url\(["']?(\/[^)"']+)["']?\)/g)) {
          await access(new URL(`.${asset}`, output));
        }
      }
    }
  }
  await access(new URL('media/two-catches-1280.jpg', output));
  assert.match(await readOutput('robots.txt'), /Sitemap: https:\/\/balimonster\.com\/sitemap\.xml/);
  assert.match(await readOutput('sitemap.xml'), /<loc>https:\/\/balimonster\.com\/<\/loc>/);
  await assert.rejects(access(new URL('_worker.js', output)), { code: 'ENOENT' });
});


test('gallery has its own metadata, real media, and working booking links', async () => {
  const html = await readOutput('gallery.html');
  assert.match(html, /rel="canonical" href="https:\/\/balimonster.com\/gallery"/);
  assert.match(html, /property="og:url" content="https:\/\/balimonster.com\/gallery"/);
  assert.match(html, /From the Water/);
  assert.equal([...html.matchAll(/<figure class="gallery-photo"/g)].length, 31);
  const videos = [...html.matchAll(/<video\b([^>]*)>/g)];
  assert.equal(videos.length, 3);
  for (const [, attributes] of videos) {
    assert.match(attributes, /controls/);
    assert.match(attributes, /preload="none"/);
    assert.match(attributes, /poster="\/media\//);
    assert.doesNotMatch(attributes, /autoPlay|autoplay/);
  }
  for (const [, href] of html.matchAll(/href="(https:\/\/wa\.me\/[^"]+)"/g)) {
    const url = new URL(href.replaceAll('&amp;', '&').replaceAll('&#x27;', "'"));
    assert.equal(url.pathname, '/15127679350');
    assert.match(url.searchParams.get('text'), /Preferred dates:/);
  }
  assert.match(await readOutput('sitemap.xml'), /<loc>https:\/\/balimonster\.com\/gallery<\/loc>/);
});

test('internal navigation and anchors resolve in the static export', async () => {
  const pages = { '/discover-nusa-penida': 'discover-nusa-penida.html', '/review/charter-home/spearfishing': 'review/charter-home/spearfishing.html', '/review/charter-home': 'review/charter-home.html', '/snorkeling': 'snorkeling.html', '/spearfishing/learn': 'spearfishing/learn.html', '/': 'index.html', '/missions': 'missions.html', '/gallery': 'gallery.html', '/charters': 'charters.html', '/spearfishing': 'spearfishing.html', '/spearfishing/trip-first': 'spearfishing/trip-first.html', '/spearfishing/crew-first': 'spearfishing/crew-first.html', '/blog/spearfishing-in-indonesia': 'blog/spearfishing-in-indonesia.html' };
  for (const [route, file] of Object.entries(pages)) {
    const html = await readOutput(file);
    assert.doesNotMatch(html, /ocean-diver\.jpg|\/og\.png|WE SLAY/);
    for (const [, href] of html.matchAll(/<a\b[^>]*href="([^"]+)"/g)) {
      const url = new URL(href, `https://balimonster.com${route}`);
      if (url.origin !== 'https://balimonster.com') continue;
      const target = pages[url.pathname];
      if (!target) { await access(new URL(`.${url.pathname}`, output)); continue; }
      if (url.hash) assert.ok((await readOutput(target)).includes(`id="${url.hash.slice(1)}"`), href);
    }
  }
});

test('published media fits Pages limits and excludes original videos', async () => {
  const files = await readdir(new URL('media/', output));
  assert.equal(files.filter(file => file.endsWith('.mp4')).length, 9);
  for (const file of files) {
    assert.match(file, /\.(jpg|mp4)$/);
    assert.ok((await stat(new URL(`media/${file}`, output))).size < 25 * 1024 * 1024, file);
  }
});


test('neutral landing and charters keep catches out of the browsing path', async () => {
  for (const file of ['charters.html']) {
    const html = await readOutput(file);
    assert.match(html, /BALI MONSTER/);
    assert.doesNotMatch(html, /(?:src|poster|content)="[^" ]*(?:two-catches|catch-closeup|blue-water-catch|sunset-crew|boat-day|sunset-return|heading-home)/);
    for (const activity of ['Snorkeling', 'Sunsets', 'Sportfishing', 'Island transfer']) assert.ok(html.includes(activity), activity);
    assert.match(html, /href="\/spearfishing"/);
    assert.match(html, /href="\/charters/);
  }
  const charter = await readOutput('charters.html');
  for (const id of ['snorkeling', 'sunsets', 'sportfishing', 'island-transfer']) assert.ok(charter.includes(`id="${id}"`));
  for (const [, href] of charter.matchAll(/href="(https:\/\/wa\.me\/[^"]+)"/g)) assert.equal(new URL(href.replaceAll('&amp;', '&')).pathname, '/15127679350');
});

 test('review feedback renders destinations, safety, founder, and catch policy', async () => {
  for (const file of ['charters.html']) {
    const html = await readOutput(file);
    for (const text of ['Nusa Penida', 'Nusa Lembongan', 'Manta Point', 'Padang Bai', 'EPIRB', 'cancel trips']) assert.ok(html.includes(text), `${file}: ${text}`);
    assert.doesNotMatch(html, /src="[^" ]*(?:penida-spearfishing|putu-commercial|fresh-fillet)/);
  }
  const html = await readOutput('spearfishing.html');
  for (const text of ['REIMAGINED.', 'Putu Ari', 'Opah Kill Bags', 'I shot a fish, can I keep it?', 'Putra Sri Ayuni', '300-litre']) assert.ok(html.includes(text), text);
  for (const photo of ['dsc00785', 'max04603', 'putu-commercial', 'fresh-fillet']) assert.ok(html.includes(`/media/${photo}-`), photo);
});

test('October 14 feedback removes camping and adds island stays and linked field notes', async () => {
  for (const file of ['charters.html']) {
    const html = await readOutput(file);
    assert.doesNotMatch(html, /camping/i);
    for (const text of ['cliffs', 'hidden bays', 'island temple', 'soft corals', 'mangrove forest', 'Multi-day trips', 'by land']) assert.ok(html.includes(text), `${file}: ${text}`);
  }
  const route = '/blog/spearfishing-in-indonesia';
  assert.ok((await readOutput('spearfishing.html')).includes(`href="${route}"`));
  const html = await readOutput('blog/spearfishing-in-indonesia.html');
  assert.ok(html.includes(`rel="canonical" href="https://balimonster.com${route}"`));
  for (const text of ['drift diving', 'Never dive alone', 'spearfishing.northbali', 'indospearfishing', 'gusame_spearfishingbali', 'tabasanbalispearfishing']) assert.ok(html.includes(text), text);
  assert.ok((await readOutput('sitemap.xml')).includes(route));
});


test('October 17 feedback places silent loops on the right pages and alphabetizes guides', async () => {
  for (const file of ['index.html', 'charters.html', 'spearfishing.html']) {
    const html = await readOutput(file);
    const expected = file === 'spearfishing.html' ? ['spearfishing-20261023'] : file === 'charters.html' ? ['penida-hero', 'manta-snorkeling-trimmed', 'snorkeling-trevally'] : ['penida-hero'];
    for (const id of expected) {
      assert.ok(html.includes(`/media/${id}.mp4`), `${file}: ${id}`);
      assert.ok(html.includes(`/media/${id}-poster.jpg`));
    }
    const loops = [...html.matchAll(/<video\b([^>]*class="loop-video"[^>]*)>/g)];
    assert.equal(loops.length, expected.length);
    for (const [, attributes] of loops) {
      assert.match(attributes, /muted/i);
      assert.match(attributes, /loop/i);
      assert.match(attributes, /playsinline/i);
    }
    assert.ok(html.includes('Play video'), 'fallback playback control renders without JS');
  }
  const spear = await readOutput('spearfishing.html');
  assert.ok(spear.indexOf('/media/dsc00785-') > spear.indexOf('id="experiences"'), 'boat photo follows the selected trip sections');
  const blog = await readOutput('blog/spearfishing-in-indonesia.html');
  const handles = [...blog.matchAll(/href="https:\/\/www.instagram.com\/([^/]+)\/"/g)].map(match => match[1]);
  assert.equal(handles.length, 5);
  assert.ok(handles.includes('mariospearfishingbali'));
  assert.deepEqual(handles, [...handles].sort());
});


test('new photos, caption-free gallery, and separate mobile booking section render', async () => {
  const gallery = await readOutput('gallery.html');
  for (const id of ['max03866','max03800','max04433','max04603','max05511']) assert.ok(gallery.includes(`/media/${id}-1280.jpg`));
  assert.doesNotMatch(gallery, /<figcaption/);
  assert.ok((await readOutput('spearfishing.html')).includes('/media/max04603-1280.jpg'));
  assert.ok((await readOutput('blog/spearfishing-in-indonesia.html')).includes('/media/max03800-1280.jpg'));
  for (const file of ['index.html','charters.html','spearfishing.html']) assert.match(await readOutput(file), /<div class="bm-mobile-booking"><a[^>]*href="https:\/\/wa.me/);
});


test('published pages omit decorative labels while retaining navigation and accessibility', async () => {
  for (const file of ['index.html','charters.html','spearfishing.html','gallery.html','missions.html','blog/spearfishing-in-indonesia.html']) {
    const html = await readOutput(file);
    assert.doesNotMatch(html, /class="(?:eyebrow|bm-kicker|bm-ticker|activity-strip|hero-side-note|image-caption|button-note)"/);
    assert.doesNotMatch(html, /GOOD DAYS START|LESS NOISE|YOUR KIND|REAL STORIES/);
    assert.equal((html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').match(/REIMAGINED/g) || []).length, file === 'spearfishing.html' ? 1 : 0);
    assert.match(html, /<h1/);
    assert.match(html, /Skip to content/);
    assert.match(html, /aria-label=/);
  }
});

 test('missions link from spearfishing and export destination details and supplied photos', async () => {
  const spear = await readOutput('spearfishing.html');
  for (const text of ['Blue Water Drifting','Reef Hunting','Andre Spearguns','href="/missions"']) assert.ok(spear.includes(text), text);
  const missions = await readOutput('missions.html');
  for (const text of ['Alas Purwo, Java','The Last Rumpon, Singaraja','Abdul Kadir','More information to come soon, but we’ve got exciting plans.','https://balimonster.com/missions']) assert.ok(missions.includes(text), text);
  for (const id of ['max04692','max04263','max04219']) assert.ok(missions.includes(`/media/${id}-1280.jpg`));
  assert.ok((await readOutput('sitemap.xml')).includes('https://balimonster.com/missions'));
});

test('follow-up preserves mission voice, full boat image, and requested section order', async () => {
  const html = await readOutput('spearfishing.html');
  assert.ok(html.includes('/media/dsc00785-1280.jpg'));
  const positions = ['id="the-hunt"','id="experiences"','EQUIPMENT','CATCH CARE'].map(text => html.indexOf(text));
  assert.ok(positions.every(n => n >= 0));
  assert.deepEqual(positions, [...positions].sort((a,b) => a-b));
  const missions = await readOutput('missions.html');
  for (const text of ['murky, Jurassic','under the stars','Balinese legend Abdul Kadir','almost always have life']) assert.ok(missions.includes(text),text);
});

test('PSA and local jukung details render with selected photos and gallery collection', async () => {
 const html = await readOutput('spearfishing.html');
 for (const text of ['BALI MONSTER’S BOAT','Putra Sri Ayuni (PSA)','Garmin Fishfinder 585','first aid kit','flares','electrical outlets','bean bags','400 HP','six guests','250 litres','Semi-enclosed cabin','BARESA CARGO','Lunch is included','Serangan, Benoa, Nusa Dua, and Padangbai','NUSA PENIDA','38 ft (about 11.6 m)']) assert.ok(html.includes(text),text);
 for (const id of ['9197','3071']) assert.ok(html.includes(`/media/jukung-${id}-1280.jpg`));
 for (const id of ['2823','3138','2800']) assert.ok(!html.includes(`/media/jukung-${id}-1280.jpg`));
 const gallery = await readOutput('gallery.html');
 for (const id of ['9197','3071','2823','3138','2800']) assert.ok(gallery.includes(`/media/jukung-${id}-1280.jpg`));
});

test('Putu leads below the hero, followed by trips, with local trips near the bottom', async () => {
 const html = await readOutput('spearfishing.html');
 const order = ['id="hero-title"', 'id="putu-title"', 'id="the-hunt"', 'href="#jukung"', 'id="experiences"', 'id="psa-title"', 'id="jukung"', 'id="faq-title"', 'id="booking-title"', 'id="cta-title"'].map(text => html.indexOf(text));
 assert.ok(order.every(position => position >= 0));
 assert.deepEqual(order, [...order].sort((a,b) => a-b));
 assert.ok(!html.includes('final-cta-inverted'));
});


test('business identity, address and email appear in every shared footer', async () => {
  for (const file of ['index.html','charters.html','spearfishing.html','gallery.html','missions.html','blog/spearfishing-in-indonesia.html','spearfishing/trip-first.html','spearfishing/crew-first.html']) {
    const html = await readOutput(file);
    const footer = html.match(/<footer[\s\S]*?<\/footer>/)?.[0];
    assert.ok(footer, file);
    for (const text of ['PT BALI MONSTER CHARTER','Since 2026','Jl. Sekuta, Gg. Batan No. 69A','Denpasar Selatan','80228','href="mailto:balimonstercharters@gmail.com"']) assert.ok(footer.includes(text), `${file}: ${text}`);
  }
});

test('review variants retain full content with distinct section orders and concise boat features', async () => {
  const baseline = await readOutput('spearfishing.html');
  const headings = html => [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map(m => m[1]);
  const baselineHeadings = headings(baseline);
  assert.ok(baseline.includes('room for six guests actively spearfishing'));
  for (const [slug, first] of [['trip-first','hunt-title'],['crew-first','putu-title']]) {
    const html = await readOutput(`spearfishing/${slug}.html`);
    assert.deepEqual(headings(html).sort(), [...baselineHeadings].sort());
    assert.match(html, /name="robots" content="noindex, nofollow"/);
    assert.equal(html.match(/<h2 id="([^"]+)"/)?.[1], first);
    assert.ok(html.includes('room for six guests actively spearfishing'));
    assert.ok(!html.includes('The boat lets us reach further zones'));
    for (const token of ['Garmin Fishfinder 585','first aid kit','flares','250 litres','bean bags','electrical outlets','Fresh water and a toilet']) assert.ok(html.includes(token), token);
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(new Set(ids).size, ids.length, 'no duplicate anchors');
  }
  assert.deepEqual(baselineHeadings.slice(0,3), ['<span style="text-transform:none">join</span> PUTU ARI','SPEARFISHING<br/>NUSA PENIDA','TRIP OPTIONS']);
});

 test('charters places the manta film below destinations and includes Putu’s supplied portrait and bio', async () => {
  const html = (await readOutput('charters.html')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
  assert.ok(html.indexOf('/media/manta-snorkeling-trimmed.mp4') > html.indexOf('<h3>Nusa Lembongan</h3>'));
  assert.ok(html.indexOf('/media/manta-snorkeling-trimmed.mp4') < html.indexOf('class="bm-story bm-snorkeling"'));
  assert.ok(html.indexOf('id="charter-captain-title"') < html.indexOf('<h2>Destinations</h2>'));
  assert.match(html, /putu-smile-1280.jpg/);
  assert.match(html, /seeing them leave with a big smile/);
});


test('charter scenario routes guests to activities and keeps availability unconfirmed', async () => {
  const home = await readOutput('review/charter-home.html');
  for (const route of ['/snorkeling', '/spearfishing']) assert.ok(home.includes(`href="${route}"`));
  assert.match(home, /Komodo/);
  assert.match(home, /G-Land and Alas Purwo/);
  assert.match(home, /name="robots" content="noindex/);
  for (const file of ['review/charter-home.html', 'snorkeling.html']) {
    const html = await readOutput(file);
    assert.match(html, /Availability is unconfirmed/);
    assert.match(html, /action="https:\/\/wa\.me\/15127679350" method="get"/);
    assert.match(html, /<select[^>]+name="text"/);
    assert.match(html, /Preferred dates: [0-9]/);
    assert.match(html, /Other dates/);
    assert.match(html, /confirm specific days/);
    assert.match(html, /2–3 days/);
    assert.doesNotMatch(html, /Book now|weeks available|booking confirmed/i);
  }
  const snorkeling = await readOutput('snorkeling.html');
  assert.match(snorkeling, /extra guides/);
  assert.match(snorkeling, /Wildlife sightings are never guaranteed/);
  const learn = await readOutput('spearfishing/learn.html');
  for (const text of ['Mertasari Beach', 'Nusa Dua', 'Serangan', 'Three-day package', 'All meals are included', 'Never dive alone']) assert.ok(learn.includes(text));
  assert.ok((await readOutput('spearfishing.html')).includes('href="/spearfishing/learn"'));
});

test('boat features remain readable and charters follow Baresa Cargo', async () => {
  const html = await readOutput('spearfishing.html');
  assert.match(html, /class="boat-name"/);
  assert.match(html, /flares · Two freezer bags/);
  for (const file of ['spearfishing.html', 'spearfishing/trip-first.html', 'spearfishing/crew-first.html', 'review/charter-home/spearfishing.html']) {
    const page = await readOutput(file);
    const local = page.indexOf('id="jukung-title"');
    const charter = page.indexOf('id="charters-title"');
    assert.ok(local >= 0 && charter > local);
  }
});


test('week enquiry carries the chosen range without JavaScript, including year boundaries', async () => {
  for (const file of ['review/charter-home.html', 'snorkeling.html']) {
    const html = await readOutput(file);
    const select = html.match(/<select[^>]*name="text"[^>]*>([\s\S]*?)<\/select>/)[1];
    const options = [...select.matchAll(/<option value="([^"]+)"[^>]*>([^<]+)<\/option>/g)];
    assert.equal(options.length, 53);
    const weeks = options.filter(option => option[2] !== 'Other dates');
    for (const [, message, label] of weeks) {
      assert.ok(message.includes(label), 'selected visible range is in the submitted WhatsApp message');
      const [start, end] = label.split(' to ').map(value => new Date(value));
      assert.equal(start.getDay(), 1);
      assert.equal(end.getDay(), 0);
      assert.equal(Math.round((end - start) / 86400000), 6);
    }
    assert.ok(weeks.some(([, , label]) => {const [a,b] = label.split(' to '); return new Date(a).getFullYear() !== new Date(b).getFullYear();}));
  }
});


test('scenario routes remain noindex and outside the production sitemap', async () => {
  const sitemap = await readOutput('sitemap.xml');
  for (const route of ['review/charter-home', 'review/charter-home/spearfishing', 'snorkeling', 'spearfishing/learn']) {
    const html = await readOutput(`${route}.html`);
    assert.match(html, /name="robots" content="noindex/);
    assert.match(html, /scenario-header/);
    assert.doesNotMatch(sitemap, new RegExp(`balimonster.com/${route}<`));
  }
});


test('November 9 feedback corrects both boat scenarios and leads snorkeling with day trips', async () => {
  for (const file of ['spearfishing.html', 'review/charter-home/spearfishing.html', 'charters.html', 'review/charter-home.html']) {
    const html = await readOutput(file);
    assert.match(html, /Putra Sri Ayuni/);
    assert.doesNotMatch(html, /Putri Sri Ayuni/);
    if (file.includes('spearfishing')) assert.match(html, /Maori Seaperch/);
  }
  const home = await readOutput('review/charter-home.html');
  for (const photo of ['dsc00652', 'giant-mantas']) assert.ok(home.includes(`/media/${photo}-1280.jpg`));
  const html = await readOutput('snorkeling.html');
  const day = html.indexOf('id="day-trip-title"');
  const wildlife = html.indexOf('id="wildlife-title"');
  const dolphin = html.indexOf('/media/penida-dolphins.mp4');
  const multi = html.indexOf('Nusa Penida multi-day trips');
  assert.ok(day > 0 && wildlife > day && dolphin > wildlife && multi > day && multi < wildlife);
  for (const fact of ['protected bays', 'Mangrove Point', 'Donut Rock', 'without snorkeling there', 'dietary restrictions', 'Soft drinks, water, and juice', 'additional cost', 'sashimi-onboard-1280.jpg']) assert.ok(html.includes(fact), fact);
  assert.match(html, /ask a pharmacist/);
  assert.doesNotMatch(html, /take it the night before/i);
  assert.match(html, /Wildlife sightings are never guaranteed/);
});


test('selected charter homepage and Penida itineraries reflect the latest feedback', async () => {
  const home = await readOutput('index.html');
  assert.match(home, /Private boat/);
  for (const text of ['EPIRB', 'cancel trips', 'dsc00652-1280.jpg', 'giant-mantas-1280.jpg']) assert.ok(home.includes(text));
  assert.doesNotMatch(home, /camping/i);
  assert.match(home, /rel="canonical" href="https:\/\/balimonster\.com\/?"/);
  const spear = await readOutput('spearfishing.html');
  assert.match(spear, /scenario-header/);
  for (const route of ['/', '/snorkeling', '/spearfishing']) assert.ok(spear.includes(`href="${route}"`));
  assert.match(home, /Three beers per guest/);
  assert.match(home, /10 guests/);
  assert.match(home, /href="\/snorkeling"/);
  const snorkel = await readOutput('snorkeling.html');
  assert.ok(snorkel.indexOf('id="day-trip-title"') < snorkel.indexOf('id="land-sea"'));
  assert.ok(snorkel.indexOf('id="multi-day"') < snorkel.indexOf('id="land-sea"'));
  for (const text of ['beach club', 'Day 1:', 'Day 2:', 'Day 3:', 'two nights', 'Sanur in the afternoon', 'All required snorkeling gear is included']) assert.ok(snorkel.includes(text), text);
  for (const file of ['index.html', 'snorkeling.html', 'charters.html', 'spearfishing.html', 'discover-nusa-penida.html']) {
    const html = await readOutput(file);
    assert.doesNotMatch(html, /Tulamben|Ceningan|Blue Lagoon|beach grill/);
  }
  const guide = await readOutput('discover-nusa-penida.html');
  for (const text of ['Donut Rock', 'Kelingking Beach', 'Broken Beach', 'Manta Point', 'Crystal Bay', 'Gamat Bay', 'Toya Pakeh', 'SD Point', 'Nusa Lembongan', '/media/kelingking-1280.jpg']) assert.ok(guide.includes(text), text);
  assert.ok(snorkel.includes('href="/discover-nusa-penida"'));
  assert.match(snorkel, /fresh sashimi/);
});


test('published day trip prices are readable and custom trips remain individually quoted', async () => {
  const spear = await readOutput('spearfishing.html');
  const snorkel = await readOutput('snorkeling.html');
  for (const value of ['8,500,000','10,000,000','12,500,000','15,000,000','17,500,000','20,000,000','4,167,000','3,333,000','nearest IDR 1,000','one dedicated guide for every 2 guests']) assert.ok(spear.includes(value), value);
  for (const value of ['4,000,000','3,500,000','3,000,000','2,600,000','2,333,000','From 1,500,000','14,000,000','everyone agrees','same final per-person rate','quoted individually']) assert.ok(snorkel.includes(value),value);
  for (const html of [spear,snorkel]) {
    assert.match(html, /<caption>/);
    assert.match(html, /scope="col"/);
    assert.ok(!html.includes('[30%]'));
    assert.ok(!html.includes('+62 ___'));
  }
  assert.match(snorkel, /id="land-sea"><h3>/);
});


test('November 22 boat totals and supplied vector branding render', async () => {
 const snorkel = (await readOutput('snorkeling.html')).replace(/<!--.*?-->/g,'');
 const table = snorkel.match(/<table><caption>Shared trip[\s\S]*?<\/table>/)[0];
 const rows = [...table.matchAll(/<tr><th scope="row">(\d+)<\/th><td>(.*?)<\/td><td>(.*?)<\/td><\/tr>/g)];
 assert.equal(rows.length,11);
 for (const [,guests,rate,total] of rows) {
  const amount = text => Number(text.replace(/[^0-9]/g,''));
  assert.equal(amount(total), Number(guests)*amount(rate));
  assert.equal(total.startsWith('From '), Number(guests)>=7);
 }
 assert.match(table, /Guests onboard[\s\S]*Price per guest[\s\S]*Total boat cost/);
 for (const file of ['index.html','snorkeling.html','spearfishing.html','gallery.html']) {
  const html = await readOutput(file);
  assert.ok(html.includes('aria-label="Bali Monster Boat Charter"'));
  assert.ok(!html.includes('/brand/bali-monster-icon.jpg'));
 }
 const spear=await readOutput('spearfishing.html');
 assert.ok(spear.includes('/brand/boat-charter-graphic.svg'));
});


test('local trip prices, separate tuition, twelve-guest rates and contact details render', async () => {
  const spear = (await readOutput('spearfishing.html')).replace(/<!--.*?-->/g,'');
  assert.match(spear, /Serangan/);
  for (const row of ['1</th><td>1,500,000</td><td>1,500,000','2</th><td>1,250,000</td><td>2,500,000','3</th><td>1,000,000</td><td>3,000,000','4</th><td>1,000,000</td><td>4,000,000','2</th><td>2,250,000</td><td>4,500,000','3 or more</th><td>2,000,000</td><td>2,000,000 × guests']) assert.ok(spear.includes(row),row);
  assert.match(spear, /Teaching classes are priced separately/);
  assert.doesNotMatch(spear, /one or two spearos/);
  const learn = await readOutput('spearfishing/learn.html');
  assert.match(learn, /one guest with one guide/);
  const snorkel = (await readOutput('snorkeling.html')).replace(/<!--.*?-->/g,'');
  for (const row of ['11</th><td>From 1,500,000</td><td>From 16,500,000','12</th><td>From 1,500,000</td><td>From 18,000,000']) assert.ok(snorkel.includes(row),row);
  for (const file of ['index.html','snorkeling.html','spearfishing.html','gallery.html','charters.html','missions.html','spearfishing/learn.html','discover-nusa-penida.html','blog/spearfishing-in-indonesia.html']) {
    const html=await readOutput(file);
    assert.equal(html.split('src="/brand/boat-charter-graphic.svg"').length-1,1,file);
    assert.match(html,/href="mailto:balimonstercharters@gmail.com"/);
    assert.doesNotMatch(html,/balimonstercharter@gmail.com/);
  }
});

test('every rate table names its currency in the caption and states its pricing basis', async () => {
  const spear = (await readOutput('spearfishing.html')).replace(/<!--.*?-->/g,'');
  const snorkel = (await readOutput('snorkeling.html')).replace(/<!--.*?-->/g,'');
  const captions = html => [...html.matchAll(/<caption>(.*?)<\/caption>/g)].map(m => m[1]);
  for (const caption of ['Nusa Penida day trip (IDR)','Serangan (IDR)','Padangbai (IDR)']) assert.ok(captions(spear).includes(caption), caption);
  assert.ok(captions(snorkel).includes('Shared trip (IDR)'));
  for (const caption of [...captions(spear), ...captions(snorkel)]) assert.match(caption, /\(IDR\)$/, caption);
  for (const html of [spear, snorkel]) {
    assert.doesNotMatch(html, /\(IDR\)<\/th>/, 'currency sits in the caption, not the column headings');
    assert.doesNotMatch(html, /USD|US\$/);
  }
  assert.match(spear, /Priced per boat: your group pays the total boat cost/);
  assert.match(spear, /Serangan is priced per boat. Padangbai is priced per guest./);
  assert.match(snorkel, /Priced per guest\./);
});

test('fish art transport is not advertised until logistics, terms and permits are confirmed', async () => {
  const spear = await readOutput('spearfishing.html');
  assert.doesNotMatch(spear, /Fish Artis|fish_artis|skull mount/i);
});
