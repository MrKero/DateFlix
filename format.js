'use strict';
/* Andere Videoformate: MKV, TS und Filme mit AC3-, E-AC3- oder DTS-Ton.
   Kann der Browser eine Datei nicht direkt abspielen, packt strom.js sie beim Abspielen um.
   Das Bild bleibt dabei möglichst unverändert, nur unpassender Ton wird umgewandelt. */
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
// Reste aus Version 1.3.0, die Filme noch zwischenspeicherte
(async () => { try { await (await navigator.storage.getDirectory()).removeEntry('filme', { recursive: true }); } catch {} })();

const prep = $('prep');
let prepCancel = null;
prep.addEventListener('cancel', e => { e.preventDefault(); if (prepCancel) prepCancel(); });
$('prepCancel').onclick = () => { if (prepCancel) prepCancel(); };
function prepShow(title, text) { $('prepTitle').textContent = title; $('prepText').textContent = text; $('prepTracks').replaceChildren(); if (!prep.open) prep.showModal(); }

/* Liefert eine abspielbare Datei oder einen Strom, null bei Abbruch, oder wirft einen Fehler mit Erklärung */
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
      native: !!codec && canPlay('audio/mp4; codecs="' + str + '"'), copy: !!codec && mseOk('audio/mp4; codecs="' + str + '"'), ok: !!codec && await t.canDecode().catch(() => false) });
  }
  let pick = tracks[0] || null;
  const usable = tracks.filter(t => t.native || t.copy || t.ok);
  if (tracks.length && !usable.length) throw Error('Der Ton dieses Films (' + (AUDIO[tracks[0].codec] || 'unbekannt') + ') lässt sich im Browser nicht lesen. Wandle ihn mit HandBrake in AAC um.');
  if (usable.length > 1) {
    pick = await chooseTrack(usable);
    if (!pick) return null;
  } else if (usable.length) pick = usable[0];

  const hevc = vcodec === 'hevc', same = c => [vstr, vstr.replace(/^hev1/, 'hvc1')].some(x => c('video/mp4; codecs="' + x + '"'));
  const vNative = same(canPlay) || !hevc && canPlay('video/webm; codecs="' + vstr + '"');
  // MKV mit H.265 öffnet nicht jeder Chrome direkt, darum läuft das immer über den Strom
  const box = /mp4|quicktime/.test(mime) || /webm/.test(mime) && canPlay('video/webm') || /matroska/.test(mime) && isChromium && !hevc;
  if (box && vNative && (!pick || pick === tracks[0] && pick.native)) return /matroska/.test(mime) ? file.slice(0, file.size, 'video/webm') : file;
  if (!MSE) throw Error('Dieser Browser ist zu alt für dieses Format. Nimm Chrome, Edge oder ein aktuelles Safari.');
  const copy = same(mseOk);
  if (!copy && !(hevc && window.VideoEncoder)) throw Error('Dieses Gerät kann das Bildformat (' + (hevc ? 'H.265' : vcodec.toUpperCase()) + ') nicht abspielen. Wandle den Film mit HandBrake in H.264 um.');
  if (pick && !pick.copy) {
    pick.to = await mb.getFirstEncodableAudioCodec(['aac', 'opus'].filter(c => mseOk('audio/mp4; codecs="' + (c === 'aac' ? 'mp4a.40.2' : 'opus') + '"')), { numberOfChannels: 2, sampleRate: 48000 });
    if (!pick.to) throw Error('Der Ton lässt sich in diesem Browser nicht umwandeln. Nimm Chrome oder Edge.');
  }
  if (!copy) say('Dieses Gerät hat keine eigene H.265-Unterstützung. Der Film wird in Software gelesen, das braucht einen schnellen Rechner.');
  return new Strom(mb, input, video, vstr, pick, !copy);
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
