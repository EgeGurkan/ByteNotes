/* ==========================================================================
   Byte Notes — Simple SVG Sidebar Icons & Cross-Platform Emoji Registry
   ========================================================================== */
(function (global) {
  'use strict';

  const SVG_OPEN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">';
  const SVG_CLOSE = '</svg>';
  const svg = (inner) => SVG_OPEN + inner + SVG_CLOSE;

  const SIMPLE_ICONS = [
    {
      id: 'compare',
      label: 'Compare',
      svg: svg('<polyline points="17 2 21 6 17 10"></polyline><line x1="3" y1="6" x2="21" y2="6"></line><polyline points="7 22 3 18 7 14"></polyline><line x1="21" y1="18" x2="3" y2="18"></line>')
    },
    {
      id: 'doc',
      label: 'Document',
      svg: svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line>')
    },
    {
      id: 'folder',
      label: 'Folder',
      svg: svg('<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>')
    },
    {
      id: 'star',
      label: 'Star',
      svg: svg('<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>')
    },
    {
      id: 'heart',
      label: 'Heart',
      svg: svg('<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>')
    },
    {
      id: 'bookmark',
      label: 'Bookmark',
      svg: svg('<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>')
    },
    {
      id: 'check',
      label: 'Check',
      svg: svg('<polyline points="20 6 9 17 4 12"></polyline>')
    },
    {
      id: 'code',
      label: 'Code',
      svg: svg('<polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline>')
    },
    {
      id: 'terminal',
      label: 'Terminal',
      svg: svg('<polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line>')
    },
    {
      id: 'table',
      label: 'Table',
      svg: svg('<rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="3" y1="15" x2="21" y2="15"></line><line x1="9" y1="3" x2="9" y2="21"></line>')
    },
    {
      id: 'bolt',
      label: 'Bolt',
      svg: svg('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>')
    },
    {
      id: 'bulb',
      label: 'Idea',
      svg: svg('<path d="M9 18h6"></path><path d="M10 22h4"></path><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"></path>')
    },
    {
      id: 'calendar',
      label: 'Calendar',
      svg: svg('<rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line>')
    },
    {
      id: 'clock',
      label: 'Clock',
      svg: svg('<circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15.5 14"></polyline>')
    },
    {
      id: 'lock',
      label: 'Lock',
      svg: svg('<rect x="3" y="11" width="18" height="11" rx="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path>')
    },
    {
      id: 'key',
      label: 'Key',
      svg: svg('<circle cx="7.5" cy="15.5" r="4.5"></circle><path d="M10.7 12.3L20 3"></path><path d="M17 6l3 3"></path>')
    },
    {
      id: 'globe',
      label: 'Globe',
      svg: svg('<circle cx="12" cy="12" r="9"></circle><line x1="3" y1="12" x2="21" y2="12"></line><path d="M12 3a14.5 14.5 0 0 1 0 18a14.5 14.5 0 0 1 0-18"></path>')
    },
    {
      id: 'home',
      label: 'Home',
      svg: svg('<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline>')
    },
    {
      id: 'briefcase',
      label: 'Work',
      svg: svg('<rect x="2" y="7" width="20" height="14" rx="2"></rect><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"></path>')
    },
    {
      id: 'book',
      label: 'Book',
      svg: svg('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>')
    },
    {
      id: 'tag',
      label: 'Tag',
      svg: svg('<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><circle cx="7" cy="7" r="1.5"></circle>')
    },
    {
      id: 'music',
      label: 'Music',
      svg: svg('<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>')
    },
    {
      id: 'flame',
      label: 'Flame',
      svg: svg('<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"></path>')
    },
    {
      id: 'rocket',
      label: 'Rocket',
      svg: svg('<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"></path><path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"></path><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"></path><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"></path>')
    }
  ];

  const ICON_BY_ID = new Map(SIMPLE_ICONS.map((x) => [x.id, x]));

  const QUICK_EMOJIS = ['📌', '⭐', '🔥', '💡', '✅', '📝', '📁', '💻', '📊', '🎯', '❤️', '🚀'];

  const EMOJI_CATEGORIES = [
    {
      id: 'faces',
      icon: '😀',
      items: [
        { ch: '😀', k: 'smile happy grin gul gulumse mutlu' },
        { ch: '😄', k: 'smile laugh happy kahkaha mutlu' },
        { ch: '😁', k: 'grin smile dis' },
        { ch: '😅', k: 'sweat smile relief ter gulumse' },
        { ch: '😂', k: 'joy laugh cry gulme' },
        { ch: '🤣', k: 'rofl laugh gulmek' },
        { ch: '😊', k: 'blush warm smile sicak gulumse' },
        { ch: '😇', k: 'angel halo melek' },
        { ch: '🙂', k: 'slight smile hafif' },
        { ch: '😉', k: 'wink goz kirp' },
        { ch: '😍', k: 'heart eyes love ask kalp' },
        { ch: '🥰', k: 'love hearts sevgi asik' },
        { ch: '😘', k: 'kiss opucuk' },
        { ch: '😎', k: 'cool sunglasses havali gozluk' },
        { ch: '🤓', k: 'nerd glasses inek gozluk' },
        { ch: '🧐', k: 'monocle inspect incele' },
        { ch: '🤔', k: 'think hmm dusun' },
        { ch: '🤨', k: 'skeptic suphe' },
        { ch: '😐', k: 'neutral notr' },
        { ch: '😑', k: 'blank tepkisiz' },
        { ch: '😶', k: 'silent sessiz' },
        { ch: '😏', k: 'smirk siritma' },
        { ch: '😒', k: 'unamused sikkin' },
        { ch: '🙄', k: 'eyeroll goz devirme' },
        { ch: '😮', k: 'wow surprised saskin' },
        { ch: '😴', k: 'sleep uyku zzz' },
        { ch: '🤯', k: 'mindblown sok beyin' },
        { ch: '🥳', k: 'party kutlama parti' },
        { ch: '😢', k: 'sad cry uzgun agla' },
        { ch: '😭', k: 'sob cry cok uzgun agla' },
        { ch: '😤', k: 'huff proud ofke' },
        { ch: '😡', k: 'angry sinirli kizgin' }
      ]
    },
    {
      id: 'gestures',
      icon: '👍',
      items: [
        { ch: '👍', k: 'thumbsup ok like iyi begen onay' },
        { ch: '👎', k: 'thumbsdown dislike kotu' },
        { ch: '👌', k: 'ok perfect harika tamam' },
        { ch: '✌️', k: 'peace victory zafer baris' },
        { ch: '🤞', k: 'fingers crossed sans umut' },
        { ch: '👏', k: 'clap applause alkis tebrik' },
        { ch: '🙌', k: 'celebrate kutlama yasasin' },
        { ch: '🤝', k: 'handshake anlasma el sıkışma' },
        { ch: '🙏', k: 'pray please thanks dua lutfen tesekkur' },
        { ch: '💪', k: 'strong muscle guc kas' },
        { ch: '👋', k: 'wave hello bye el salla merhaba' },
        { ch: '✍️', k: 'write not yaz el' },
        { ch: '☝️', k: 'point up yukari bir' },
        { ch: '👉', k: 'point right sag ok' },
        { ch: '👈', k: 'point left sol ok' },
        { ch: '👇', k: 'point down asagi' },
        { ch: '✋', k: 'stop hand dur el' },
        { ch: '🫶', k: 'heart hands kalp el' },
        { ch: '🧠', k: 'brain idea akil beyin' },
        { ch: '👀', k: 'eyes look bak goz' },
        { ch: '👨‍💻', k: 'developer coder yazilimci' },
        { ch: '👩‍💻', k: 'developer coder yazilimci' },
        { ch: '🎉', k: 'party confetti kutlama' },
        { ch: '✨', k: 'sparkle magic yildiz parilti' }
      ]
    },
    {
      id: 'symbols',
      icon: '✅',
      items: [
        { ch: '✅', k: 'check done green onay tamam yapildi' },
        { ch: '☑️', k: 'checkbox done kutu onay' },
        { ch: '❌', k: 'cross error cancel carpi hata iptal' },
        { ch: '⚠️', k: 'warning alert uyari dikkat' },
        { ch: '🚫', k: 'prohibited yasak dur' },
        { ch: '❓', k: 'question soru' },
        { ch: '❗', k: 'exclamation unlem onemli' },
        { ch: '💯', k: '100 hundred perfect yuz mukemmel' },
        { ch: '⭐', k: 'star favorite yildiz favori' },
        { ch: '🌟', k: 'glow star parlayan yildiz' },
        { ch: '🔥', k: 'fire hot flame ates alev sicak' },
        { ch: '💥', k: 'boom bang patlama' },
        { ch: '❤️', k: 'heart red love kalp sevgi ask' },
        { ch: '🧡', k: 'orange heart turuncu kalp' },
        { ch: '💛', k: 'yellow heart sari kalp' },
        { ch: '💚', k: 'green heart yesil kalp' },
        { ch: '💙', k: 'blue heart mavi kalp' },
        { ch: '💜', k: 'purple heart mor kalp' },
        { ch: '🖤', k: 'black heart siyah kalp' },
        { ch: '🔔', k: 'bell reminder bildirim zil hatirlatma' },
        { ch: '🔕', k: 'mute silent sessiz' },
        { ch: '💬', k: 'comment chat mesaj yorum' },
        { ch: '💭', k: 'thought bubble dusunce' },
        { ch: '➡️', k: 'right arrow sag ok' },
        { ch: '⬅️', k: 'left arrow sol ok' },
        { ch: '⬆️', k: 'up arrow yukari ok' },
        { ch: '⬇️', k: 'down arrow asagi ok' },
        { ch: '🔄', k: 'sync refresh yenile esitle' },
        { ch: '➕', k: 'plus add arti ekle' },
        { ch: '➖', k: 'minus eksi cikar' },
        { ch: '🔴', k: 'red circle kirmizi' },
        { ch: '🟢', k: 'green circle yesil' },
        { ch: '🔵', k: 'blue circle mavi' },
        { ch: '🟡', k: 'yellow circle sari' }
      ]
    },
    {
      id: 'work',
      icon: '💻',
      items: [
        { ch: '📝', k: 'note memo write not yaz' },
        { ch: '📄', k: 'document page belge sayfa' },
        { ch: '📃', k: 'page doc belge' },
        { ch: '📑', k: 'tabs bookmark sekme yer imi' },
        { ch: '📒', k: 'notebook defter' },
        { ch: '📓', k: 'notebook defter not' },
        { ch: '📚', k: 'books library kitap kutuphane' },
        { ch: '📖', k: 'open book kitap oku' },
        { ch: '📁', k: 'folder directory klasor dizin' },
        { ch: '📂', k: 'open folder acik klasor' },
        { ch: '🗂️', k: 'index dividers arsiv kart' },
        { ch: '📌', k: 'pin tack sabitle igne' },
        { ch: '📍', k: 'location pin konum' },
        { ch: '📎', k: 'paperclip attachment ek atac' },
        { ch: '✏️', k: 'pencil edit kalem duzenle' },
        { ch: '🖊️', k: 'pen tukenmez kalem' },
        { ch: '💻', k: 'laptop computer code bilgisayar yazilim' },
        { ch: '🖥️', k: 'desktop monitor ekran masaustu' },
        { ch: '⌨️', k: 'keyboard klavye' },
        { ch: '📱', k: 'phone mobile telefon' },
        { ch: '📊', k: 'chart graph excel grafik tablo' },
        { ch: '📈', k: 'growth chart artis' },
        { ch: '📉', k: 'decline chart dusus' },
        { ch: '📅', k: 'calendar date takvim tarih' },
        { ch: '⏰', k: 'alarm clock saat hatirlatici' },
        { ch: '⏳', k: 'hourglass time kum saati zaman' },
        { ch: '🔒', k: 'lock private secure kilit gizli' },
        { ch: '🔑', k: 'key password anahtar sifre' },
        { ch: '🔍', k: 'search find ara bul' },
        { ch: '⚙️', k: 'gear settings ayarlar cark' },
        { ch: '🐛', k: 'bug hata bocek' },
        { ch: '🧪', k: 'test lab deney' }
      ]
    },
    {
      id: 'nature',
      icon: '🌿',
      items: [
        { ch: '🌞', k: 'sun bright gunes' },
        { ch: '🌙', k: 'moon night ay gece' },
        { ch: '☁️', k: 'cloud bulut' },
        { ch: '🌧️', k: 'rain yagmur' },
        { ch: '❄️', k: 'snow winter kar kis' },
        { ch: '🌈', k: 'rainbow gokkusagi' },
        { ch: '⚡', k: 'lightning bolt yildirim hiz' },
        { ch: '🌸', k: 'cherry blossom spring cicek ilkbahar' },
        { ch: '🌻', k: 'sunflower summer aycicegi yaz' },
        { ch: '🍂', k: 'autumn leaf fall yaprak sonbahar' },
        { ch: '🍁', k: 'maple leaf sonbahar' },
        { ch: '🌿', k: 'herb leaf plant bitki yesil' },
        { ch: '🌱', k: 'seedling sprout filiz' },
        { ch: '🌲', k: 'evergreen tree cam agac' },
        { ch: '🌊', k: 'wave ocean sea dalga deniz' },
        { ch: '🌍', k: 'earth globe dunya' },
        { ch: '🐱', k: 'cat kedi' },
        { ch: '🐶', k: 'dog kopek' },
        { ch: '🦊', k: 'fox tilki' },
        { ch: '🦉', k: 'owl baykus' },
        { ch: '🦋', k: 'butterfly kelebek' },
        { ch: '🐝', k: 'bee ari' },
        { ch: '☕', k: 'coffee tea kahve cay mola' },
        { ch: '🍕', k: 'pizza food yemek' }
      ]
    },
    {
      id: 'objects',
      icon: '🚀',
      items: [
        { ch: '🚀', k: 'rocket launch space roket uzay hiz' },
        { ch: '🎯', k: 'target goal hedef amac' },
        { ch: '💡', k: 'bulb idea ampul fikir' },
        { ch: '🏆', k: 'trophy win kupa basari' },
        { ch: '🥇', k: 'medal first madalya birincilik' },
        { ch: '🎁', k: 'gift present hediye' },
        { ch: '🎵', k: 'music note muzik nota' },
        { ch: '🎧', k: 'headphones audio kulaklik' },
        { ch: '📷', k: 'camera photo kamera foto' },
        { ch: '🎬', k: 'video movie film' },
        { ch: '🎨', k: 'art palette boya tasarim' },
        { ch: '🏠', k: 'home house ev' },
        { ch: '🏢', k: 'office building ofis bina' },
        { ch: '✈️', k: 'plane travel ucak seyahat' },
        { ch: '🚗', k: 'car araba' },
        { ch: '🛒', k: 'cart shop alisveris sepet' },
        { ch: '💳', k: 'card payment kart odeme' },
        { ch: '💰', k: 'money cash para' },
        { ch: '🧰', k: 'toolbox arac gerec' },
        { ch: '🔨', k: 'hammer cekic yapim' },
        { ch: '🛡️', k: 'shield security kalkan guvenlik' },
        { ch: '🧭', k: 'compass pusula yon' },
        { ch: '🇹🇷', k: 'turkey turkiye bayrak' },
        { ch: '🏁', k: 'flag finish bayrak bitis' }
      ]
    }
  ];

  const EMOJI_SHORTCODES = {
    ':smile:': '😄', ':gul:': '😄',
    ':grin:': '😁',
    ':joy:': '😂', ':kahkaha:': '😂',
    ':wink:': '😉',
    ':love:': '❤️', ':kalp:': '❤️', ':heart:': '❤️',
    ':cool:': '😎',
    ':think:': '🤔', ':dusun:': '🤔',
    ':party:': '🥳', ':parti:': '🥳',
    ':thumbsup:': '👍', ':+1:': '👍',
    ':clap:': '👏', ':alkis:': '👏',
    ':ok:': '👌', ':tamam:': '👌',
    ':check:': '✅', ':onay:': '✅',
    ':cross:': '❌', ':x:': '❌',
    ':warn:': '⚠️', ':uyari:': '⚠️',
    ':fire:': '🔥', ':ates:': '🔥',
    ':star:': '⭐', ':yildiz:': '⭐',
    ':rocket:': '🚀', ':roket:': '🚀',
    ':bulb:': '💡', ':fikir:': '💡',
    ':pin:': '📌', ':sabitle:': '📌',
    ':note:': '📝', ':not:': '📝',
    ':folder:': '📁', ':klasor:': '📁',
    ':calendar:': '📅', ':takvim:': '📅',
    ':clock:': '⏰', ':saat:': '⏰',
    ':lock:': '🔒', ':kilit:': '🔒',
    ':key:': '🔑', ':anahtar:': '🔑',
    ':bug:': '🐛',
    ':sparkle:': '✨', ':sparkles:': '✨',
    ':100:': '💯',
    ':bell:': '🔔', ':zil:': '🔔',
    ':coffee:': '☕', ':kahve:': '☕',
    ':book:': '📖', ':kitap:': '📖',
    ':music:': '🎵', ':muzik:': '🎵',
    ':sun:': '☀️', ':gunes:': '☀️',
    ':moon:': '🌙', ':ay:': '🌙',
    ':tr:': '🇹🇷'
  };

  function getSvgById(id) {
    const entry = ICON_BY_ID.get(id);
    return entry ? entry.svg : '';
  }

  function renderIconHtml(iconId, extraClass) {
    if (!iconId || typeof iconId !== 'string') return '';
    const cls = extraClass ? ' ' + extraClass : '';
    if (iconId.startsWith('svg:')) {
      const svgMarkup = getSvgById(iconId.slice(4));
      if (!svgMarkup) return '';
      return `<span class="item-icon${cls}" aria-hidden="true">${svgMarkup}</span>`;
    }
    const esc = global.BN_SEARCH && typeof global.BN_SEARCH.escapeHtml === 'function'
      ? global.BN_SEARCH.escapeHtml
      : (s) => String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
    return `<span class="item-icon item-icon-emoji${cls}" aria-hidden="true">${esc(iconId)}</span>`;
  }

  function extractLeadingEmoji(str) {
    const s = String(str || '').trim();
    if (!s) return '';
    try {
      const m = s.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/u);
      return m ? m[1] : '';
    } catch (_) {
      return '';
    }
  }

  global.BN_ICONS = {
    SIMPLE_ICONS,
    QUICK_EMOJIS,
    EMOJI_CATEGORIES,
    EMOJI_SHORTCODES,
    getSvgById,
    renderIconHtml,
    extractLeadingEmoji
  };
})(window);
