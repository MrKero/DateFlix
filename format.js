'use strict';
/* Andere Videoformate: MKV, TS und Filme mit AC3-, E-AC3- oder DTS-Ton.
   Kann der Browser eine Datei nicht direkt abspielen, wird sie auf dem Gerät in MP4 umgepackt.
   Das Bild bleibt dabei unverändert, nur unpassender Ton wird umgewandelt. Nichts wird hochgeladen. */
const canPlay = t => film.canPlayType(t) !== '';
const isChromium = !!window.chrome || /Chrome\//.test(navigator.userAgent);
const LANG = { ger: 'Deutsch', deu: 'Deutsch', de: 'Deutsch', eng: 'Englisch', en: 'Englisch', tur: 'Türkisch', tr: 'Türkisch', fre: 'Französisch', fra: 'Französisch', spa: 'Spanisch', ita: 'Italienisch', jpn: 'Japanisch', kor: 'Koreanisch', ara: 'Arabisch', rus: 'Russisch' };
const AUDIO = { ac3: 'Dolby Digital', eac3: 'Dolby Digital Plus', dts: 'DTS', truehd: 'Dolby TrueHD', aac: 'AAC', mp3: 'MP3', opus: 'Opus', flac: 'FLAC', vorbis: 'Vorbis' };

let libs = null;
function loadLibs() {
  return libs = libs || (async () => {
    const mb = await import('./mediabunny.min.mjs');
    const [a, d] = await Promise.all([import('./mediabunny-ac3.min.mjs'), import('./mediabunny-dts.min.mjs')]);
    a.registerAc3Decoder(); d.registerDtsDecoder();
    return mb;
  })().catch(e => { libs = null; throw e; });
}
const filmDir = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('filme', { create: true });
async function clearFilms(keep) {
  try { const d = await filmDir(); for await (const n of d.keys()) if (n !== keep) await d.removeEntry(n).catch(() => {}); } catch {}
}
if (navigator.storage && navigator.storage.getDirectory) clearFilms();

const prep = $('prep');
let prepCancel = null;
prep.addEventListener('cancel', e => { e.preventDefault(); if (prepCancel) prepCancel(); });
$('prepCancel').onclick = () => { if (prepCancel) prepCancel(); };
function prepShow(title, text) { $('prepTitle').textContent = title; $('prepText').textContent = text; $('prepBar').hidden = true; $('prepTracks').replaceChildren(); if (!prep.open) prep.showModal(); }

class Stop extends Error {}
/* Liefert eine abspielbare Datei, null bei Abbruch, oder wirft einen Fehler mit Erklärung */
async function prepareFile(file) {
  let mb;
  try { mb = await loadLibs(); } catch { return file; } // Bibliothek fehlt: Browser soll es direkt versuchen
  const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
  let mime, video, audios;
  try {
    mime = (await input.getFormat()).mimeType;
    video = await input.getPrimaryVideoTrack();
    audios = await input.getAudioTracks();
  } catch {
    if (/\.(avi|wmv|flv|divx|mpg|mpeg|vob|rmvb?)$/i.test(file.name)) throw Error('Das Format ' + file.name.split('.').pop().toUpperCase() + ' geht im Browser nicht. Wandle den Film mit HandBrake in MP4 um.');
    return file;
  }
  if (!video) throw Error('In dieser Datei ist kein Bild, das der Browser lesen kann.');
  const vcodec = await video.getCodec(), vstr = await video.getCodecParameterString();
  if (!vcodec) throw Error('Das Bildformat dieses Films kennt der Browser nicht. Wandle ihn mit HandBrake in MP4 um.');
  const tracks = [];
  for (const t of audios) {
    const codec = await t.getCodec(), str = codec && await t.getCodecParameterString();
    tracks.push({ t, codec, lang: await t.getLanguageCode(), name: await t.getName(), ch: await t.getNumberOfChannels().catch(() => 0),
      native: !!codec && canPlay('audio/mp4; codecs="' + str + '"'), ok: !!codec && await t.canDecode().catch(() => false) });
  }
  let pick = tracks[0] || null;
  const usable = tracks.filter(t => t.native || t.ok);
  if (tracks.length && !usable.length) throw Error('Der Ton dieses Films (' + (AUDIO[tracks[0].codec] || 'unbekannt') + ') lässt sich im Browser nicht lesen. Wandle ihn mit HandBrake in AAC um.');
  if (usable.length > 1) {
    pick = await chooseTrack(usable);
    if (!pick) return null;
  } else if (usable.length) pick = usable[0];

  const vNative = canPlay('video/mp4; codecs="' + vstr + '"') || canPlay('video/webm; codecs="' + vstr + '"');
  const box = /mp4|quicktime/.test(mime) || /webm/.test(mime) && canPlay('video/webm') || /matroska/.test(mime) && isChromium;
  if (box && vNative && (!pick || pick === tracks[0] && pick.native)) { prep.close(); return /matroska/.test(mime) ? file.slice(0, file.size, 'video/webm') : file; }
  if (!vNative && !await video.canDecode().catch(() => false)) throw Error('Dieses Gerät kann das Bildformat (' + (vcodec === 'hevc' ? 'H.265' : vcodec.toUpperCase()) + ') nicht abspielen. Wandle den Film mit HandBrake in H.264 um.');

  /* Umpacken */
  prepShow('Film wird vorbereitet', vNative ? 'Das Bild bleibt unverändert. Das dauert je nach Größe ein paar Sekunden bis wenige Minuten.' : 'Das Bild muss umgerechnet werden. Das kann lange dauern.');
  $('prepBar').hidden = false; $('prepBar').value = 0;
  let conv = null, handle = null, dir = null, stopped = false;
  prepCancel = () => { stopped = true; if (conv) conv.cancel().catch(() => {}); };
  const name = 'film-' + randomCode(8) + '.mp4';
  try {
    let target, buffer = null;
    try {
      const est = await navigator.storage.estimate();
      if (est.quota - est.usage < file.size * 1.05) throw new Stop('Zu wenig Speicherplatz im Browser. Nötig sind etwa ' + (file.size / 1e9).toFixed(1).replace('.', ',') + ' GB.');
      await clearFilms();
      dir = await filmDir(); handle = await dir.getFileHandle(name, { create: true });
      target = new mb.StreamTarget(await handle.createWritable(), { chunked: true });
    } catch (e) {
      if (e instanceof Stop) throw e;
      if (file.size > 1.2e9) throw new Stop('Dieser Browser kann so große Filme nicht umpacken. Nimm Chrome oder Edge am PC oder Mac.');
      handle = null; target = buffer = new mb.BufferTarget();
    }
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: false }), target });
    const acodec = await mb.getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: 48000 });
    conv = await mb.Conversion.init({
      input, output, showWarnings: false,
      video: t => t.id !== video.id ? { discard: true } : vNative ? {} : { codec: 'avc', forceTranscode: true },
      audio: t => !pick || t.id !== pick.t.id ? { discard: true } : pick.native ? {} : { codec: acodec || 'opus', numberOfChannels: 2, sampleRate: 48000, bitrate: 192000, forceTranscode: true }
    });
    if (!conv.isValid || !conv.utilizedTracks.some(t => t.id === video.id)) throw new Stop('Dieser Film lässt sich hier nicht umpacken. Wandle ihn mit HandBrake in MP4 um.');
    if (pick && !conv.utilizedTracks.some(t => t.id === pick.t.id)) throw new Stop('Der Ton lässt sich in diesem Browser nicht umwandeln. Nimm Chrome oder Edge.');
    if (stopped) return null;
    conv.onProgress = p => { $('prepBar').value = p; $('prepText').textContent = Math.floor(p * 100) + ' % fertig'; };
    await conv.execute();
    if (stopped) return null;
    return buffer ? new Blob([buffer.buffer], { type: 'video/mp4' }) : new File([await handle.getFile()], name, { type: 'video/mp4' });
  } catch (e) {
    if (dir) dir.removeEntry(name).catch(() => {});
    if (stopped) return null;
    console.warn(e);
    throw e instanceof Stop ? e : Error('Das Vorbereiten hat nicht geklappt. Wandle den Film mit HandBrake in MP4 um.');
  } finally { prepCancel = null; prep.close(); }
}
function chooseTrack(list) {
  return new Promise(done => {
    prepShow('Welche Tonspur?', 'Alle im Raum hören dieselbe Sprache.');
    const end = v => { prepCancel = null; prep.close(); done(v); };
    prepCancel = () => end(null);
    for (const x of list) {
      const b = document.createElement('button'), t = document.createElement('span'), s = document.createElement('small');
      t.textContent = LANG[x.lang] || x.name || (x.lang && x.lang !== 'und' ? x.lang : 'Tonspur ' + (list.indexOf(x) + 1));
      s.textContent = [x.name && x.name !== t.textContent ? x.name : '', AUDIO[x.codec] || x.codec, x.ch === 6 ? '5.1' : x.ch === 8 ? '7.1' : x.ch === 2 ? 'Stereo' : ''].filter(Boolean).join(', ');
      b.append(t, s); b.onclick = () => end(x);
      $('prepTracks').append(b);
    }
  });
}
