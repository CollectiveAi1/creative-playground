/**
 * Creative Playground — activities for ages 6–10.
 *
 * Plain ES5-compatible JS + React.createElement. No build step, no JSX, no
 * runtime compiler: the file the browser loads is the file you edit. `h` is
 * aliased to React.createElement to keep the markup readable.
 *
 * Everything is local: state lives in React, persistence lives in localStorage,
 * audio comes from one shared AudioContext, and speech uses the device engine.
 * There are no network calls anywhere in this file.
 */
(function () {
  'use strict';

  var h = React.createElement;
  var useState = React.useState;
  var useEffect = React.useEffect;
  var useRef = React.useRef;
  var useCallback = React.useCallback;
  var useMemo = React.useMemo;

  /* ------------------------------------------------------------------ *
   * Storage
   * ------------------------------------------------------------------ */

  var KEYS = {
    name: 'childName',
    drawings: 'drawings',
    stories: 'customStories',
    log: 'activityLog',
    stickers: 'stickers',
    usage: 'usage',
    pin: 'parentPin',
    settings: 'settings',
    grants: 'timeGrants'
  };

  // Every localStorage touch goes through these two. Private-mode Safari and a
  // full quota both throw on write, and a child should never see that surface.
  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      var parsed = JSON.parse(raw);
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch (err) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      return false;
    }
  }

  function todayKey() {
    return new Date().toDateString();
  }

  /* ------------------------------------------------------------------ *
   * Small shared helpers
   * ------------------------------------------------------------------ */

  var PRAISE = [
    'Awesome!', 'Perfect!', 'You got it!', 'Brilliant!', 'Amazing work!',
    'Fantastic!', 'Incredible!', 'Well done!', 'Super smart!', 'Outstanding!',
    'You nailed it!', 'Excellent!', 'Way to go!', "You're on fire!",
    "That's the one!", 'Sharp thinking!', 'Nice work!', 'You figured it out!'
  ];

  // Wrong answers never get negative feedback — only another invitation to try.
  var ENCOURAGE = [
    'So close! Try again.',
    'Almost! Give it one more go.',
    "Not quite, but you're thinking hard. Try again!",
    "Good try! Let's look again.",
    'Nice effort! One more time.'
  ];

  function pick(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function shuffle(list) {
    var out = list.slice();
    for (var i = out.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  function randomInt(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  function classNames() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) {
      if (arguments[i]) out.push(arguments[i]);
    }
    return out.join(' ');
  }

  /* ------------------------------------------------------------------ *
   * Shared hooks
   * ------------------------------------------------------------------ */

  /**
   * Timers that cannot outlive the screen that scheduled them. Every activity
   * schedules delayed feedback ("next word in 1.6s"), and a child who taps Back
   * mid-countdown would otherwise get a setState on an unmounted component.
   */
  function useTimers() {
    var store = useRef([]);

    useEffect(function () {
      return function () {
        store.current.forEach(clearTimeout);
        store.current = [];
      };
    }, []);

    return useMemo(function () {
      return {
        after: function (fn, ms) {
          store.current.push(setTimeout(fn, ms));
        },
        clear: function () {
          store.current.forEach(clearTimeout);
          store.current = [];
        }
      };
    }, []);
  }

  /**
   * A one-shot gate that is truthful inside the same frame.
   *
   * Children tap fast and repeatedly. `if (answered) return` reads the value
   * from the render that is already on screen, so two taps dispatched before
   * React re-renders both see `false` and both score. A ref is updated
   * synchronously, so the second tap sees the first one.
   */
  function useLatch() {
    var closed = useRef(false);
    var shownState = useState(false);
    var shown = shownState[0];
    var setShown = shownState[1];

    return {
      /** True only for the first caller since the last reset. */
      take: function () {
        if (closed.current) return false;
        closed.current = true;
        setShown(true);
        return true;
      },
      reset: function () {
        closed.current = false;
        setShown(false);
      },
      // `shown` drives rendering; the ref above is the truth for logic.
      shown: shown
    };
  }

  /**
   * The behaviour a dialog needs beyond looking like one: Escape closes it,
   * the page behind it stops scrolling, and focus starts inside it instead of
   * back on the button that opened it. Without the scroll lock, scrolling the
   * parent dashboard on a phone moved the page underneath instead.
   */
  function useModalChrome(onClose) {
    var surfaceRef = useRef(null);

    useEffect(function () {
      var previousOverflow = document.body.style.overflow;
      var previouslyFocused = document.activeElement;
      document.body.style.overflow = 'hidden';

      function onKeyDown(event) {
        if (event.key === 'Escape' && onClose) {
          event.preventDefault();
          onClose();
        }
      }
      document.addEventListener('keydown', onKeyDown);

      // Only claim focus if the dialog has not already placed it (a PIN field
      // with autoFocus, for instance).
      var surface = surfaceRef.current;
      if (surface && !surface.contains(document.activeElement)) {
        var target = surface.querySelector('input, textarea, button');
        if (target && target.focus) target.focus();
      }

      return function () {
        document.body.style.overflow = previousOverflow;
        document.removeEventListener('keydown', onKeyDown);
        if (previouslyFocused && previouslyFocused.focus) {
          try { previouslyFocused.focus(); } catch (err) { /* element is gone */ }
        }
      };
    }, [onClose]);

    return surfaceRef;
  }

  /* ------------------------------------------------------------------ *
   * Activity log + stickers
   * ------------------------------------------------------------------ */

  function logActivity(type, detail) {
    var entries = readJSON(KEYS.log, []);
    if (!Array.isArray(entries)) entries = [];
    entries.push({ type: type, detail: detail || '', timestamp: Date.now() });
    // Capped so the log cannot grow without bound on a shared device.
    writeJSON(KEYS.log, entries.slice(-300));
  }

  var STICKERS = {
    'memory-win': { icon: '🃏', label: 'Memory Master' },
    'simon-5': { icon: '🎵', label: 'Sound Sleuth' },
    'word-5': { icon: '📖', label: 'Word Wizard' },
    'math-level': { icon: '🔢', label: 'Number Ninja' },
    'rhythm-win': { icon: '🥁', label: 'Beat Keeper' },
    'sequence-win': { icon: '📚', label: 'Story Sorter' },
    'odd-win': { icon: '🔍', label: 'Detective' },
    'pattern-win': { icon: '🧩', label: 'Pattern Pro' },
    'clock-win': { icon: '⏰', label: 'Time Keeper' },
    'rhyme-win': { icon: '🎤', label: 'Rhyme Maker' },
    artist: { icon: '🎨', label: 'Artist' },
    author: { icon: '✍️', label: 'Author' }
  };

  function earnedStickers() {
    var list = readJSON(KEYS.stickers, []);
    return Array.isArray(list) ? list : [];
  }

  /** Awards a sticker once. Returns true only the first time it is earned. */
  function awardSticker(id, speak) {
    if (!STICKERS[id]) return false;
    var owned = earnedStickers();
    if (owned.indexOf(id) !== -1) return false;
    owned.push(id);
    if (!writeJSON(KEYS.stickers, owned)) return false;
    logActivity('sticker', STICKERS[id].label);
    if (speak) speak('You earned the ' + STICKERS[id].label + ' sticker!');
    return true;
  }

  /* ------------------------------------------------------------------ *
   * Settings
   * ------------------------------------------------------------------ */

  var DEFAULT_SETTINGS = {
    voiceEnabled: true,
    soundEnabled: true,
    reducedMotion: false,
    dyslexiaFont: false,
    largeText: false,
    dailyLimitMinutes: 0, // 0 means no limit
    customWords: '' // parent-supplied Word Builder words, as typed
  };

  function loadSettings() {
    var stored = readJSON(KEYS.settings, {});
    var merged = {};
    Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
      merged[key] = stored && stored[key] !== undefined ? stored[key] : DEFAULT_SETTINGS[key];
    });
    return merged;
  }

  /**
   * Accessibility choices are applied to <html> so they cover every screen and
   * survive navigation, rather than being threaded through each component.
   */
  function applySettingsToDocument(settings) {
    var root = document.documentElement;
    root.classList.toggle('reduce-motion', !!settings.reducedMotion);
    root.classList.toggle('font-dyslexia', !!settings.dyslexiaFont);
    root.classList.toggle('text-large', !!settings.largeText);
  }

  /* ------------------------------------------------------------------ *
   * Audio — one shared context for the whole app
   * ------------------------------------------------------------------ */

  // A fresh AudioContext per tone exhausts the browser's hardware-context limit
  // after a few dozen notes and silences the app, so we keep exactly one.
  var audioContext = null;
  var audioMuted = false;

  function setAudioMuted(muted) {
    audioMuted = !!muted;
  }

  function getAudioContext() {
    if (audioMuted) return null;
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try {
      if (!audioContext) audioContext = new Ctor();
      // Browsers start the context suspended until a user gesture.
      if (audioContext.state === 'suspended' && audioContext.resume) audioContext.resume();
      return audioContext;
    } catch (err) {
      return null;
    }
  }

  function playTone(frequency, durationMs) {
    var ctx = getAudioContext();
    if (!ctx) return;
    try {
      var oscillator = ctx.createOscillator();
      var gain = ctx.createGain();
      var seconds = durationMs / 1000;
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      // Ramp in and out — a square-edged gain change clicks audibly.
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + seconds);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + seconds + 0.02);
    } catch (err) {
      /* audio is decorative; never let it break a game */
    }
  }

  function playCorrectSound() { playTone(659, 180); }
  function playWrongSound() { playTone(196, 220); }

  /* ------------------------------------------------------------------ *
   * Speech
   * ------------------------------------------------------------------ */

  function speechSupported() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  function SpeechRecognitionCtor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  var PREFERRED_VOICES = [
    'Samantha', 'Alex', 'Victoria', 'Karen',
    'Google US English', 'Google UK English Female',
    'Microsoft Zira', 'Microsoft David'
  ];

  function chooseVoice() {
    var voices = window.speechSynthesis.getVoices();
    if (!voices || !voices.length) return null;

    var enhanced = voices.filter(function (voice) {
      return /Natural|Premium|Enhanced/.test(voice.name) && voice.lang.indexOf('en') === 0;
    });
    if (enhanced.length) return enhanced[0];

    for (var i = 0; i < PREFERRED_VOICES.length; i++) {
      var wanted = PREFERRED_VOICES[i];
      var match = voices.filter(function (voice) {
        return voice.name.indexOf(wanted) !== -1 && voice.lang.indexOf('en') === 0;
      })[0];
      if (match) return match;
    }

    var regional = voices.filter(function (voice) {
      return voice.lang.indexOf('en-US') === 0 || voice.lang.indexOf('en-GB') === 0;
    })[0];
    if (regional) return regional;

    return voices.filter(function (voice) {
      return voice.lang.indexOf('en') === 0;
    })[0] || null;
  }

  /* ------------------------------------------------------------------ *
   * Shared layout pieces
   * ------------------------------------------------------------------ */

  function BackButton(props) {
    return h('button', {
      onClick: props.onClick,
      'aria-label': props.label || 'Go back',
      className: 'bg-white text-gray-700 font-bold py-3 px-5 rounded-full shadow-lg'
    }, '← Back');
  }

  function Badge(props) {
    return h('div', {
      className: 'bg-white rounded-full px-4 py-2 font-bold text-gray-700'
    }, props.children);
  }

  /**
   * The frame every activity screen shares: gradient background, back button,
   * title, and an optional score badge.
   */
  function ActivityScreen(props) {
    return h('div', { className: 'min-h-screen ' + props.gradient + ' p-6' },
      h('div', { className: (props.width || 'max-w-3xl') + ' mx-auto' },
        h('div', { className: 'flex items-center justify-between mb-6 gap-3' },
          h(BackButton, { onClick: props.onBack }),
          h('h2', { className: 'text-3xl font-bold text-white drop-shadow text-center' }, props.title),
          props.badge ? h(Badge, null, props.badge) : h('div', { className: 'w-20' })
        ),
        props.children
      )
    );
  }

  function Card(props) {
    return h('div', {
      className: classNames('bg-white rounded-3xl shadow-xl p-6', props.className)
    }, props.children);
  }

  /** A short line of feedback under a game. Empty string renders nothing. */
  function FeedbackLine(props) {
    if (!props.text) return null;
    return h('p', {
      role: 'status',
      className: 'text-center text-xl font-bold text-gray-800 mt-6 mb-2'
    }, props.text);
  }

  /* ================================================================== *
   * Screen: name entry
   * ================================================================== */

  function NameScreen(props) {
    var nameState = useState('');
    var name = nameState[0];
    var setName = nameState[1];

    function submit() {
      var trimmed = name.trim();
      if (!trimmed) return;
      writeJSON(KEYS.name, trimmed);
      props.onNamed(trimmed);
      props.speak('Welcome ' + trimmed + "! Let's have fun and learn together!");
    }

    return h('div', {
      className: 'min-h-screen flex items-center justify-center p-6 bg-gradient-to-br from-purple-500 via-pink-500 to-orange-400'
    },
      h('div', { className: 'bg-white rounded-3xl shadow-2xl p-8 max-w-md w-full bounce-in' },
        h('div', { className: 'text-center mb-6' },
          h('div', { className: 'text-6xl mb-4' }, '🎨'),
          h('h1', { className: 'text-4xl font-bold text-purple-600 mb-2' }, 'Creative Playground'),
          h('p', { className: 'text-gray-600 text-lg' }, 'Your fun learning space!')
        ),
        h('div', { className: 'mb-6' },
          h('label', {
            htmlFor: 'child-name',
            className: 'block text-xl font-semibold text-gray-700 mb-3'
          }, "What's your name?"),
          h('input', {
            id: 'child-name',
            type: 'text',
            value: name,
            maxLength: 20,
            autoFocus: true,
            onChange: function (event) { setName(event.target.value); },
            onKeyDown: function (event) { if (event.key === 'Enter') submit(); },
            className: 'w-full px-4 py-3 text-lg border-4 border-purple-300 rounded-2xl focus:outline-none focus:border-purple-500',
            placeholder: 'Type your name...'
          })
        ),
        h('button', {
          onClick: submit,
          disabled: !name.trim(),
          className: 'w-full bg-gradient-to-r from-purple-500 to-pink-500 text-white font-bold py-4 px-6 rounded-2xl text-xl disabled:opacity-50 disabled:cursor-not-allowed hover:shadow-lg transform hover:scale-105 transition-all'
        }, "Let's Start! 🚀")
      )
    );
  }

  /* ================================================================== *
   * Screen: home
   * ================================================================== */

  function HomeScreen(props) {
    var tiles = [
      { id: 'draw', icon: '🎨', title: 'Drawing Studio', color: 'from-blue-400 to-blue-600' },
      { id: 'games', icon: '🎮', title: 'Mini Games', color: 'from-green-400 to-green-600' },
      { id: 'story', icon: '📚', title: 'Story Time', color: 'from-purple-400 to-purple-600' }
    ];

    function open(tile) {
      props.speak('Opening ' + tile.title + '!');
      props.onNavigate(tile.id);
    }

    return h('div', {
      className: 'min-h-screen bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 p-6'
    },
      h('div', { className: 'max-w-4xl mx-auto' },
        h('div', { className: 'text-center mb-8 bounce-in' },
          h('h1', { className: 'text-4xl md:text-5xl font-bold text-white mb-2' }, 'Hi ', props.userName, '! 👋'),
          h('p', { className: 'text-xl text-white opacity-90' }, 'What do you want to do today?')
        ),
        h('div', { className: 'flex justify-center mb-8' },
          h('button', {
            onClick: props.onStartListening,
            'aria-label': 'Tap to talk',
            className: classNames(
              'bg-white text-purple-600 font-bold py-4 px-8 rounded-full text-lg shadow-lg transform transition-all',
              props.isListening ? 'listening-pulse scale-110' : 'hover:scale-105'
            )
          }, props.isListening ? '👂 Listening...' : '🎤 Tap to Talk')
        ),
        h('div', { className: 'grid grid-cols-1 md:grid-cols-3 gap-6 mb-8' },
          tiles.map(function (tile, index) {
            return h('button', {
              key: tile.id,
              onClick: function () { open(tile); },
              className: 'game-card bg-white rounded-3xl shadow-xl p-6 cursor-pointer bounce-in w-full',
              style: { animationDelay: index * 0.1 + 's' }
            },
              h('div', { className: 'bg-gradient-to-br ' + tile.color + ' rounded-2xl p-6 mb-4' },
                h('div', { className: 'text-6xl text-center' }, tile.icon)
              ),
              h('h3', { className: 'text-2xl font-bold text-center text-gray-800' }, tile.title)
            );
          })
        ),
        h('div', { className: 'text-center' },
          h('button', {
            onClick: props.onOpenParentArea,
            className: 'text-white opacity-70 hover:opacity-100 text-sm underline'
          }, '👨‍👩‍👧 Parent Dashboard')
        )
      )
    );
  }

  /* ================================================================== *
   * Screen: drawing studio
   * ================================================================== */

  var BRUSH_COLORS = [
    '#000000', '#FF0000', '#00A32E', '#0000FF',
    '#FFC400', '#FF00FF', '#00C2CB', '#FF7A00'
  ];

  var DRAWING_PROMPTS = [
    'Draw a happy sun!',
    'Draw your favorite animal',
    'Draw a magical castle',
    'Draw a rainbow',
    'Draw your family',
    'Draw a silly monster',
    'Draw your dream house',
    'Draw a flying car'
  ];

  // How many strokes Undo can walk back. Strokes are stored as points rather
  // than as bitmap snapshots, so history costs kilobytes instead of megabytes
  // per step; the limit is only there to keep "undo everything" from being a
  // way to wipe a long picture one tap at a time.
  var UNDO_LIMIT = 40;

  function DrawingStudio(props) {
    var canvasRef = useRef(null);
    var colorState = useState(BRUSH_COLORS[0]);
    var sizeState = useState(6);
    var eraserState = useState(false);
    var promptState = useState('');
    var strokeCountState = useState(0);

    var color = colorState[0], setColor = colorState[1];
    var brushSize = sizeState[0], setBrushSize = sizeState[1];
    var isEraser = eraserState[0], setIsEraser = eraserState[1];
    var prompt = promptState[0], setPrompt = promptState[1];
    var strokeCount = strokeCountState[0], setStrokeCount = strokeCountState[1];

    var speak = props.speak;

    /**
     * The drawing is kept as a list of strokes, each a run of points in
     * normalised 0..1 coordinates, rather than only as pixels on the canvas.
     * That is what makes Undo possible, and it means a rotate or a resize
     * redraws the artwork at the new size crisply instead of stretching a
     * bitmap that was captured for the old one.
     */
    var strokesRef = useRef([]);
    var activeRef = useRef(null);
    // Undo may not walk back past this index. Keeps a very long session's undo
    // history shallow without ever discarding part of the picture.
    var undoFloorRef = useRef(0);
    // Live style, read inside pointer handlers that were created on an earlier
    // render. Without this, changing colour mid-stroke would not take effect.
    var styleRef = useRef({ color: BRUSH_COLORS[0], size: 6, eraser: false });

    useEffect(function () {
      styleRef.current = { color: color, size: brushSize, eraser: isEraser };
    }, [color, brushSize, isEraser]);

    function canvasSize() {
      var canvas = canvasRef.current;
      if (!canvas) return { width: 1, height: 1 };
      var rect = canvas.getBoundingClientRect();
      return {
        width: Math.max(1, Math.round(rect.width)),
        height: Math.max(1, Math.round(rect.height))
      };
    }

    function applyStyle(ctx, stroke) {
      ctx.strokeStyle = stroke.eraser ? '#FFFFFF' : stroke.color;
      ctx.lineWidth = stroke.eraser ? stroke.size * 3 : stroke.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }

    /** Repaints white, then replays every committed stroke. */
    function redraw() {
      var canvas = canvasRef.current;
      if (!canvas) return;
      var size = canvasSize();
      var ctx = canvas.getContext('2d');

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, size.width, size.height);

      strokesRef.current.forEach(function (stroke) {
        if (stroke.points.length === 0) return;
        applyStyle(ctx, stroke);
        ctx.beginPath();
        stroke.points.forEach(function (point, index) {
          var x = point.x * size.width;
          var y = point.y * size.height;
          if (index === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        // A single tap is a dot, which needs an explicit short segment to show.
        if (stroke.points.length === 1) {
          ctx.lineTo(stroke.points[0].x * size.width + 0.01, stroke.points[0].y * size.height);
        }
        ctx.stroke();
      });
    }

    /**
     * Sizes the backing bitmap to the element's real pixel size. Without this
     * the canvas keeps its default 300x150 buffer, stretched by CSS — so
     * strokes land away from the finger and look blurry.
     */
    useEffect(function () {
      var canvas = canvasRef.current;
      if (!canvas) return undefined;

      function fit() {
        var ratio = window.devicePixelRatio || 1;
        var size = canvasSize();
        if (canvas.width === size.width * ratio && canvas.height === size.height * ratio) return;

        canvas.width = size.width * ratio;
        canvas.height = size.height * ratio;
        var ctx = canvas.getContext('2d');
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        redraw();
      }

      fit();
      window.addEventListener('resize', fit);
      window.addEventListener('orientationchange', fit);
      return function () {
        window.removeEventListener('resize', fit);
        window.removeEventListener('orientationchange', fit);
      };
      // redraw closes over refs only, so one subscription for the screen's life.
      // eslint-disable-next-line
    }, []);

    useEffect(function () {
      speak('Welcome to the drawing studio! Pick a color and start creating!');
    }, [speak]);

    function normalisedPosition(event) {
      var rect = canvasRef.current.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) / Math.max(1, rect.width),
        y: (event.clientY - rect.top) / Math.max(1, rect.height)
      };
    }

    // Pointer events cover mouse, touch and stylus in one path, and capture
    // keeps the stroke alive if the finger slides outside the canvas.
    function startStroke(event) {
      var canvas = canvasRef.current;
      if (!canvas) return;
      event.preventDefault();
      if (canvas.setPointerCapture) {
        try { canvas.setPointerCapture(event.pointerId); } catch (err) { /* not fatal */ }
      }

      var style = styleRef.current;
      activeRef.current = {
        color: style.color,
        size: style.size,
        eraser: style.eraser,
        points: [normalisedPosition(event)]
      };

      var size = canvasSize();
      var ctx = canvas.getContext('2d');
      applyStyle(ctx, activeRef.current);
      ctx.beginPath();
      ctx.moveTo(
        activeRef.current.points[0].x * size.width,
        activeRef.current.points[0].y * size.height
      );
    }

    function continueStroke(event) {
      var stroke = activeRef.current;
      if (!stroke) return;
      event.preventDefault();

      var point = normalisedPosition(event);
      stroke.points.push(point);

      // Only the new segment is drawn, not the whole history — a full replay on
      // every pointermove would stutter badly on a tablet.
      var size = canvasSize();
      var ctx = canvasRef.current.getContext('2d');
      applyStyle(ctx, stroke);
      ctx.lineTo(point.x * size.width, point.y * size.height);
      ctx.stroke();
    }

    function endStroke(event) {
      var stroke = activeRef.current;
      var canvas = canvasRef.current;
      if (canvas && canvas.releasePointerCapture && event.pointerId !== undefined) {
        try { canvas.releasePointerCapture(event.pointerId); } catch (err) { /* not fatal */ }
      }
      if (!stroke) return;
      activeRef.current = null;

      var committed = strokesRef.current.concat([stroke]);
      strokesRef.current = committed;
      // Every stroke is kept for the replay, so the picture never loses detail;
      // the floor only limits how far back Undo may walk.
      undoFloorRef.current = Math.max(0, committed.length - UNDO_LIMIT);
      setStrokeCount(committed.length);

      // A tap with no movement is a dot; the live path drew nothing for it.
      if (stroke.points.length === 1) redraw();
    }

    function undoStroke() {
      if (strokesRef.current.length <= undoFloorRef.current) {
        speak('Nothing left to undo.');
        return;
      }
      strokesRef.current = strokesRef.current.slice(0, -1);
      setStrokeCount(strokesRef.current.length);
      redraw();
    }

    function clearCanvas() {
      strokesRef.current = [];
      activeRef.current = null;
      undoFloorRef.current = 0;
      setStrokeCount(0);
      redraw();
      speak('Canvas cleared! Ready for a new masterpiece!');
    }

    function toggleEraser() {
      var next = !isEraser;
      setIsEraser(next);
      speak(next ? 'Eraser mode on!' : 'Switched to drawing!');
    }

    function showIdea() {
      var idea = pick(DRAWING_PROMPTS);
      setPrompt(idea);
      speak(idea);
    }

    function saveDrawing() {
      var canvas = canvasRef.current;
      if (!canvas) return;
      var saved = readJSON(KEYS.drawings, []);
      if (!Array.isArray(saved)) saved = [];
      saved.push({
        id: Date.now(),
        data: canvas.toDataURL('image/png'),
        timestamp: new Date().toISOString()
      });
      // Drawings are the largest thing we store; keep the most recent 30 so a
      // long session cannot fill the storage quota and start failing silently.
      var stored = writeJSON(KEYS.drawings, saved.slice(-30));
      if (!stored) {
        speak('This device is out of space for new drawings. Ask a grown-up to free some up.');
        return;
      }
      logActivity('drawing', 'Saved a drawing');
      awardSticker('artist', speak);
      speak('Great job! Your drawing is saved!');
    }

    return h('div', {
      className: 'min-h-screen bg-gradient-to-br from-yellow-400 via-orange-400 to-red-400 p-4'
    },
      h('div', { className: 'max-w-4xl mx-auto' },
        h('div', { className: 'flex items-center justify-between mb-4 gap-3' },
          h(BackButton, { onClick: props.onBack }),
          h('h2', { className: 'text-3xl font-bold text-white drop-shadow' }, '🎨 Drawing Studio'),
          h('div', { className: 'w-20' })
        ),

        prompt ? h('div', { className: 'bg-white rounded-2xl p-4 mb-4 text-center shadow-lg bounce-in' },
          h('p', { className: 'text-xl font-bold text-purple-600' }, '✨ ', prompt)
        ) : null,

        h('div', { className: 'bg-white rounded-3xl shadow-2xl p-4 mb-4 canvas-container' },
          h('canvas', {
            ref: canvasRef,
            onPointerDown: startStroke,
            onPointerMove: continueStroke,
            onPointerUp: endStroke,
            onPointerCancel: endStroke,
            onPointerLeave: endStroke,
            'aria-label': 'Drawing canvas',
            className: 'w-full h-96 border-4 border-gray-200 rounded-2xl cursor-crosshair'
          })
        ),

        h('div', { className: 'bg-white rounded-2xl p-4 mb-4 shadow-lg' },
          h('div', { className: 'flex items-center justify-between flex-wrap gap-3' },
            h('div', { className: 'flex gap-2 flex-wrap items-center' },
              BRUSH_COLORS.map(function (swatch) {
                var active = color === swatch && !isEraser;
                return h('button', {
                  key: swatch,
                  'aria-label': 'Choose color ' + swatch,
                  'aria-pressed': active,
                  onClick: function () {
                    setColor(swatch);
                    setIsEraser(false);
                  },
                  className: classNames(
                    'w-12 h-12 rounded-full border-4 transition-all',
                    active ? 'border-black scale-110' : 'border-gray-300'
                  ),
                  style: { backgroundColor: swatch }
                });
              }),
              h('button', {
                onClick: toggleEraser,
                'aria-label': 'Eraser',
                'aria-pressed': isEraser,
                className: classNames(
                  'w-12 h-12 rounded-full border-4 flex items-center justify-center text-2xl transition-all',
                  isEraser ? 'border-black bg-pink-100 scale-110' : 'border-gray-300 bg-gray-100'
                )
              }, '🧹')
            ),
            h('div', { className: 'flex items-center gap-2' },
              h('label', {
                htmlFor: 'brush-size',
                className: 'text-gray-700 font-semibold'
              }, 'Size:'),
              h('input', {
                id: 'brush-size',
                type: 'range',
                min: '2',
                max: '20',
                value: brushSize,
                onChange: function (event) { setBrushSize(Number(event.target.value)); },
                className: 'w-24'
              })
            )
          )
        ),

        h('div', { className: 'grid grid-cols-2 md:grid-cols-4 gap-3' },
          // Undo comes first, and is the one button a child reaches for most:
          // one stray line used to mean clearing the whole picture.
          h('button', {
            onClick: undoStroke,
            disabled: strokeCount <= undoFloorRef.current,
            'aria-label': 'Undo the last stroke',
            className: 'bg-amber-500 hover:bg-amber-600 text-white font-bold py-3 px-4 rounded-2xl shadow-lg transform hover:scale-105 transition-all disabled:opacity-40 disabled:cursor-not-allowed'
          }, '↩️ Undo'),
          h('button', {
            onClick: showIdea,
            className: 'bg-purple-500 hover:bg-purple-600 text-white font-bold py-3 px-4 rounded-2xl shadow-lg transform hover:scale-105 transition-all'
          }, '💡 Idea'),
          h('button', {
            onClick: saveDrawing,
            disabled: strokeCount === 0,
            className: 'bg-green-500 hover:bg-green-600 text-white font-bold py-3 px-4 rounded-2xl shadow-lg transform hover:scale-105 transition-all disabled:opacity-40 disabled:cursor-not-allowed'
          }, '💾 Save'),
          h('button', {
            onClick: clearCanvas,
            className: 'bg-red-500 hover:bg-red-600 text-white font-bold py-3 px-4 rounded-2xl shadow-lg transform hover:scale-105 transition-all'
          }, '🗑️ Clear')
        )
      )
    );
  }

  /* ================================================================== *
   * Game: Memory Match
   * ================================================================== */

  var MEMORY_FACES = ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼'];

  // Sixteen cards is a real stretch for a six-year-old, and the game offered no
  // way down from it. Each level is still always winnable.
  var MEMORY_LEVELS = [
    { id: 'easy', label: 'Easy', pairs: 4 },
    { id: 'medium', label: 'Medium', pairs: 6 },
    { id: 'hard', label: 'Hard', pairs: 8 }
  ];

  function MemoryMatch(props) {
    var cardsState = useState([]);
    var flippedState = useState([]);
    var matchedState = useState([]);
    var movesState = useState(0);
    var wonState = useState(false);
    var levelState = useState(MEMORY_LEVELS[1]);

    var cards = cardsState[0], setCards = cardsState[1];
    var flipped = flippedState[0], setFlipped = flippedState[1];
    var matched = matchedState[0], setMatched = matchedState[1];
    var moves = movesState[0], setMoves = movesState[1];
    var won = wonState[0], setWon = wonState[1];
    var level = levelState[0], setLevel = levelState[1];

    var speak = props.speak;
    var timers = useTimers();
    // Two cards tapped in the same frame would otherwise both read the same
    // empty `flipped`, dropping one of the flips. Refs hold the live truth.
    var flippedRef = useRef([]);
    var matchedRef = useRef([]);
    var movesRef = useRef(0);
    var wonRef = useRef(false);
    var cardsRef = useRef([]);

    function deal(forLevel) {
      var faces = MEMORY_FACES.slice(0, forLevel.pairs);
      var dealt = shuffle(faces.concat(faces)).map(function (emoji, index) {
        return { id: index, emoji: emoji };
      });
      flippedRef.current = [];
      matchedRef.current = [];
      movesRef.current = 0;
      wonRef.current = false;
      cardsRef.current = dealt;
      setCards(dealt);
      setFlipped([]);
      setMatched([]);
      setMoves(0);
      setWon(false);
    }

    useEffect(function () {
      deal(MEMORY_LEVELS[1]);
      speak('Match all the pairs to win! Tap cards to flip them!');
      // deal only touches refs and setState, both stable for this screen.
      // eslint-disable-next-line
    }, [speak]);

    function flip(index) {
      if (wonRef.current) return;
      if (flippedRef.current.length === 2) return;
      if (flippedRef.current.indexOf(index) !== -1) return;
      if (matchedRef.current.indexOf(index) !== -1) return;

      var next = flippedRef.current.concat([index]);
      flippedRef.current = next;
      setFlipped(next);
      if (next.length < 2) return;

      var moveCount = movesRef.current + 1;
      movesRef.current = moveCount;
      setMoves(moveCount);

      var deck = cardsRef.current;
      var first = next[0];
      var second = next[1];
      if (!deck[first] || !deck[second]) return;

      if (deck[first].emoji === deck[second].emoji) {
        var nextMatched = matchedRef.current.concat([first, second]);
        matchedRef.current = nextMatched;
        setMatched(nextMatched);
        playCorrectSound();
        timers.after(function () {
          flippedRef.current = [];
          setFlipped([]);
        }, 500);
        if (nextMatched.length === deck.length) {
          wonRef.current = true;
          setWon(true);
          timers.after(function () {
            speak('Amazing! You won in ' + moveCount + ' moves!');
            logActivity('game', 'Memory Match (' + level.label + ') won in ' + moveCount + ' moves');
            awardSticker('memory-win', speak);
          }, 600);
        }
      } else {
        playWrongSound();
        timers.after(function () {
          flippedRef.current = [];
          setFlipped([]);
        }, 900);
      }
    }

    function chooseLevel(next) {
      timers.clear();
      setLevel(next);
      deal(next);
      speak(next.label + ' mode. ' + next.pairs + ' pairs to find!');
    }

    return h(ActivityScreen, {
      title: '🃏 Memory Match',
      gradient: 'bg-gradient-to-br from-purple-400 via-pink-400 to-red-400',
      width: 'max-w-4xl',
      onBack: props.onBack,
      badge: 'Moves: ' + moves
    },
      h('div', { className: 'flex gap-2 justify-center mb-6 flex-wrap' },
        MEMORY_LEVELS.map(function (entry) {
          return h('button', {
            key: entry.id,
            onClick: function () { chooseLevel(entry); },
            'aria-pressed': level.id === entry.id,
            className: classNames(
              'font-bold py-2 px-5 rounded-full text-sm shadow',
              level.id === entry.id ? 'bg-white text-purple-600' : 'bg-white bg-opacity-50 text-gray-700'
            )
          }, entry.label);
        })
      ),
      h('div', { className: 'grid grid-cols-4 gap-4 mb-6' },
        cards.map(function (card, index) {
          var revealed = flipped.indexOf(index) !== -1 || matched.indexOf(index) !== -1;
          return h('button', {
            key: card.id,
            onClick: function () { flip(index); },
            'aria-label': revealed ? 'Card showing ' + card.emoji : 'Face down card',
            className: classNames(
              'game-card aspect-square rounded-2xl shadow-lg flex items-center justify-center text-5xl cursor-pointer transition-all',
              revealed
                ? 'bg-gradient-to-br from-yellow-300 to-orange-400'
                : 'bg-gradient-to-br from-blue-400 to-purple-500'
            )
          }, revealed ? card.emoji : '');
        })
      ),
      won ? h('p', {
        role: 'status',
        className: 'text-center text-2xl font-bold text-white drop-shadow mb-4'
      }, '🎉 You found every pair!') : null,
      h('button', {
        onClick: function () {
          timers.clear();
          deal(level);
          speak('Starting a new game!');
        },
        className: 'w-full bg-white text-purple-600 font-bold py-4 px-6 rounded-2xl text-xl shadow-lg hover:shadow-xl transform hover:scale-105 transition-all'
      }, '🔄 New Game')
    );
  }

  /* ================================================================== *
   * Game: Color Simon
   * ================================================================== */

  var SIMON_PADS = [
    { id: 0, color: 'bg-red-500', name: 'red', tone: 262 },
    { id: 1, color: 'bg-blue-500', name: 'blue', tone: 330 },
    { id: 2, color: 'bg-green-500', name: 'green', tone: 392 },
    { id: 3, color: 'bg-yellow-500', name: 'yellow', tone: 523 }
  ];

  function ColorSimon(props) {
    var patternState = useState([]);
    var inputState = useState([]);
    var showingState = useState(false);
    var litState = useState(null);
    var scoreState = useState(0);
    var playingState = useState(false);

    var pattern = patternState[0], setPattern = patternState[1];
    var input = inputState[0], setInput = inputState[1];
    var showing = showingState[0], setShowing = showingState[1];
    var lit = litState[0], setLit = litState[1];
    var score = scoreState[0], setScore = scoreState[1];
    var playing = playingState[0], setPlaying = playingState[1];

    var speak = props.speak;
    var timers = useTimers();
    // Same reason as Word Builder: a fast double-tap must not be judged against
    // a stale copy of the pattern or of what has been entered so far.
    var patternRef = useRef([]);
    var inputRef = useRef([]);
    var scoreRef = useRef(0);
    /**
     * Shuts the pads between finishing a round and the next pattern starting.
     * Without it the pads stayed live through that 1.2s pause, and one extra
     * celebratory tap was read as the first answer of the next round — against
     * a pattern that had not been shown yet, so it was always wrong and the
     * game ended. Children tap in exactly that moment.
     */
    var lockedRef = useRef(false);
    var lockedState = useState(false);
    var locked = lockedState[0], setLocked = lockedState[1];

    function lockPads(value) {
      lockedRef.current = value;
      setLocked(value);
    }

    useEffect(function () {
      speak('Watch the pattern and repeat it! Ready?');
    }, [speak]);

    /** Lights and sounds each pad in turn, then hands control to the child. */
    function playPattern(sequence) {
      setShowing(true);
      var delay = 420;

      sequence.forEach(function (padIndex) {
        timers.after(function () {
          setLit(padIndex);
          playTone(SIMON_PADS[padIndex].tone, 380);
        }, delay);
        delay += 420;

        timers.after(function () { setLit(null); }, delay);
        delay += 220;
      });

      timers.after(function () {
        setShowing(false);
        lockPads(false);
        speak('Your turn!');
      }, delay);
    }

    function startGame() {
      timers.clear();
      setPlaying(true);
      setScore(0);
      scoreRef.current = 0;
      var sequence = [randomInt(0, 3)];
      patternRef.current = sequence;
      inputRef.current = [];
      lockPads(true);
      setPattern(sequence);
      setInput([]);
      speak('Watch carefully!');
      playPattern(sequence);
    }

    function tapPad(padId) {
      if (showing || !playing || lockedRef.current) return;
      setLit(padId);
      playTone(SIMON_PADS[padId].tone, 260);
      timers.after(function () { setLit(null); }, 200);

      var expected = patternRef.current;
      var next = inputRef.current.concat([padId]);
      if (next[next.length - 1] !== expected[next.length - 1]) {
        inputRef.current = [];
        lockPads(true);
        setPlaying(false);
        setInput([]);
        playWrongSound();
        speak(pick(ENCOURAGE) + ' Your score was ' + scoreRef.current + '.');
        return;
      }

      inputRef.current = next;
      setInput(next);
      if (next.length !== expected.length) return;

      // Round complete: the pads close until the next pattern has played.
      lockPads(true);
      var nextScore = scoreRef.current + 1;
      scoreRef.current = nextScore;
      setScore(nextScore);
      logActivity('game', 'Color Simon round ' + nextScore);
      if (nextScore >= 5) awardSticker('simon-5', speak);
      speak(pick(PRAISE) + ' Score: ' + nextScore);

      timers.after(function () {
        var grown = patternRef.current.concat([randomInt(0, 3)]);
        patternRef.current = grown;
        inputRef.current = [];
        setPattern(grown);
        setInput([]);
        playPattern(grown);
      }, 1200);
    }

    return h(ActivityScreen, {
      title: '🎵 Color Simon',
      gradient: 'bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500',
      width: 'max-w-4xl',
      onBack: props.onBack,
      badge: 'Score: ' + score
    },
      h('div', { className: 'grid grid-cols-2 gap-6 mb-6 max-w-md mx-auto' },
        SIMON_PADS.map(function (pad) {
          var padsClosed = locked || showing || !playing;
          return h('button', {
            key: pad.id,
            onClick: function () { tapPad(pad.id); },
            disabled: padsClosed,
            'aria-label': pad.name + ' pad',
            className: classNames(
              'aspect-square rounded-3xl shadow-2xl transition-all duration-100',
              pad.color,
              lit === pad.id ? 'scale-95 brightness-150' : 'hover:scale-105',
              padsClosed ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer active:scale-90'
            )
          });
        })
      ),
      !playing ? h('button', {
        onClick: startGame,
        className: 'w-full max-w-md mx-auto block bg-white text-purple-600 font-bold py-4 px-6 rounded-2xl text-xl shadow-lg hover:shadow-xl transform hover:scale-105 transition-all'
      }, score > 0 ? '🔄 Try Again' : '▶️ Start Game') : null,
      playing ? h('div', {
        role: 'status',
        className: 'text-center text-white text-xl font-bold drop-shadow'
      }, showing
        ? 'Watch closely...'
        : locked
          ? 'Nice one! Here comes the next pattern...'
          : 'Repeat the pattern! (' + input.length + '/' + pattern.length + ')') : null
    );
  }

  /* ================================================================== *
   * Game: Word Builder
   * ================================================================== */

  /**
   * Graded by length so the game grows with the child instead of staying on
   * three-letter words forever. A parent can add their own words in the
   * dashboard; those join the pool at whichever tier their length puts them in.
   */
  var SPELLING_WORDS = [
    { word: 'CAT', hint: 'A furry pet that meows' },
    { word: 'DOG', hint: 'A pet that barks and wags its tail' },
    { word: 'SUN', hint: 'It shines bright in the sky' },
    { word: 'BUS', hint: 'A big vehicle that carries lots of people' },
    { word: 'HAT', hint: 'You wear it on your head' },
    { word: 'CUP', hint: 'You drink out of it' },
    { word: 'BED', hint: 'You sleep in it' },
    { word: 'PIG', hint: 'A farm animal that says oink' },
    { word: 'MOON', hint: 'You see it at night in the sky' },
    { word: 'STAR', hint: 'It twinkles in the night sky' },
    { word: 'TREE', hint: 'It has leaves and grows tall' },
    { word: 'FISH', hint: 'It swims in water' },
    { word: 'BIRD', hint: 'It has wings and can fly' },
    { word: 'FROG', hint: 'It hops and says ribbit' },
    { word: 'BOOK', hint: 'You read this for stories' },
    { word: 'RAIN', hint: 'Water falling from the clouds' },
    { word: 'CAKE', hint: 'A sweet treat for a birthday' },
    { word: 'BOAT', hint: 'It floats on the water' },
    { word: 'HOUSE', hint: 'A building where people live' },
    { word: 'SNAKE', hint: 'A long animal with no legs' },
    { word: 'TRAIN', hint: 'It runs along tracks' },
    { word: 'APPLE', hint: 'A crunchy red or green fruit' },
    { word: 'CLOUD', hint: 'It floats in the sky and can bring rain' },
    { word: 'BREAD', hint: 'You make a sandwich with it' },
    { word: 'SMILE', hint: 'What your face does when you are happy' },
    { word: 'GRASS', hint: 'The green plant that covers a lawn' }
  ];

  /** Shorter words first, then longer ones as the score climbs. */
  function spellingPool(score, extraWords) {
    var all = SPELLING_WORDS.concat(extraWords || []);
    var maxLength = score < 4 ? 3 : score < 9 ? 4 : 9;
    var tier = all.filter(function (entry) { return entry.word.length <= maxLength; });
    // A parent whose custom list is all long words must still get a playable
    // game, so an empty tier falls back to everything available.
    return tier.length ? tier : all;
  }

  /**
   * Parent-supplied words, stored as plain text and parsed here. Anything that
   * is not letters is dropped rather than rejected with an error — a trailing
   * comma should not be a failure a parent has to debug.
   */
  function parseCustomWords(raw) {
    if (typeof raw !== 'string' || !raw) return [];
    var seen = {};
    return raw.split(/[\s,;\n]+/).reduce(function (out, piece) {
      var word = piece.replace(/[^A-Za-z]/g, '').toUpperCase();
      if (word.length < 2 || word.length > 8 || seen[word]) return out;
      seen[word] = true;
      out.push({ word: word, hint: 'A word a grown-up added for you' });
      return out;
    }, []);
  }

  function WordBuilder(props) {
    var typedState = useState('');
    var targetState = useState(SPELLING_WORDS[0]);
    var tilesState = useState([]);
    var scoreState = useState(0);
    var feedbackState = useState('');

    var typed = typedState[0], setTyped = typedState[1];
    var target = targetState[0], setTarget = targetState[1];
    var tiles = tilesState[0], setTiles = tilesState[1];
    var score = scoreState[0], setScore = scoreState[1];
    var feedback = feedbackState[0], setFeedback = feedbackState[1];

    var speak = props.speak;
    var timers = useTimers();
    // Children mash tiles. Two taps inside one frame would otherwise both read
    // the same pre-render `typed`, so the first letter would be lost and its
    // tile un-greyed. These refs are the source of truth for an in-progress
    // attempt; the matching state exists only to drive rendering.
    var typedRef = useRef('');
    var usedRef = useRef({});
    var tilesRef = useRef([]);
    var targetRef = useRef(SPELLING_WORDS[0]);
    var scoreRef = useRef(0);

    var extraWords = useMemo(function () {
      return parseCustomWords(props.settings && props.settings.customWords);
    }, [props.settings && props.settings.customWords]);
    var extraRef = useRef(extraWords);
    useEffect(function () { extraRef.current = extraWords; }, [extraWords]);

    var newWord = useCallback(function () {
      var entry = pick(spellingPool(scoreRef.current, extraRef.current));
      var dealt = shuffle(entry.word.split('')).map(function (letter, index) {
        return { id: index, letter: letter, used: false };
      });
      typedRef.current = '';
      usedRef.current = {};
      tilesRef.current = dealt;
      targetRef.current = entry;
      setTarget(entry);
      setTyped('');
      setFeedback('');
      setTiles(dealt);
      timers.after(function () {
        speak('Spell the word: ' + entry.word);
      }, 400);
    }, [speak, timers]);

    useEffect(function () {
      newWord();
    }, [newWord]);

    function resetTiles() {
      typedRef.current = '';
      usedRef.current = {};
      setTyped('');
      setFeedback('');
      setTiles(function (current) {
        return current.map(function (tile) {
          return { id: tile.id, letter: tile.letter, used: false };
        });
      });
    }

    function tapTile(tileId) {
      if (usedRef.current[tileId]) return;

      // Letters never change within a word, so reading them from the dealt copy
      // is safe; only `used` is volatile, and that lives in the ref.
      var letter = null;
      for (var i = 0; i < tilesRef.current.length; i++) {
        if (tilesRef.current[i].id === tileId) { letter = tilesRef.current[i].letter; break; }
      }
      if (letter === null) return;

      usedRef.current[tileId] = true;
      var nextTyped = typedRef.current + letter;
      typedRef.current = nextTyped;
      setTyped(nextTyped);
      setTiles(function (current) {
        return current.map(function (item) {
          return item.id === tileId
            ? { id: item.id, letter: item.letter, used: true }
            : item;
        });
      });

      var word = targetRef.current.word;
      if (nextTyped === word) {
        var nextScore = scoreRef.current + 1;
        scoreRef.current = nextScore;
        setScore(nextScore);
        setFeedback('🎉 ' + pick(PRAISE));
        playCorrectSound();
        speak(pick(PRAISE) + ' You spelled it correctly!');
        logActivity('game', 'Word Builder spelled ' + word);
        if (nextScore >= 5) awardSticker('word-5', speak);
        // This is the line that used to call a string as a function and throw,
        // which killed the game the first time a child got a word right.
        timers.after(newWord, 1600);
      } else if (nextTyped.length === word.length) {
        setFeedback(pick(ENCOURAGE));
        playWrongSound();
        speak(pick(ENCOURAGE));
        timers.after(resetTiles, 1100);
      }
    }

    /**
     * A real keyboard spells the word too. Children on a laptop or with a
     * tablet keyboard case reached for the keys and nothing happened, which
     * reads as the game being broken. Each letter key claims the leftmost
     * unused tile holding it, so typing and tapping stay in sync.
     */
    useEffect(function () {
      function onKeyDown(event) {
        if (event.metaKey || event.ctrlKey || event.altKey) return;

        if (event.key === 'Backspace' || event.key === 'Escape') {
          event.preventDefault();
          resetTiles();
          return;
        }

        if (!/^[a-zA-Z]$/.test(event.key)) return;
        var wanted = event.key.toUpperCase();
        for (var i = 0; i < tilesRef.current.length; i++) {
          var tile = tilesRef.current[i];
          if (tile.letter === wanted && !usedRef.current[tile.id]) {
            event.preventDefault();
            tapTile(tile.id);
            return;
          }
        }
      }

      window.addEventListener('keydown', onKeyDown);
      return function () { window.removeEventListener('keydown', onKeyDown); };
      // tapTile and resetTiles read through refs, so one listener is enough.
      // eslint-disable-next-line
    }, []);

    return h(ActivityScreen, {
      title: '📝 Word Builder',
      gradient: 'bg-gradient-to-br from-green-400 via-teal-400 to-blue-500',
      width: 'max-w-4xl',
      onBack: props.onBack,
      badge: 'Score: ' + score
    },
      h('div', { className: 'bg-white rounded-3xl shadow-2xl p-8 mb-6 text-center' },
        h('p', { className: 'text-2xl font-bold text-gray-700 mb-4' }, 'Listen and spell the word!'),
        h('div', { className: 'flex justify-center gap-3 mb-6 flex-wrap' },
          h('button', {
            onClick: function () { speak('The word is: ' + target.word); },
            className: 'bg-blue-500 hover:bg-blue-600 text-white font-bold py-3 px-6 rounded-xl shadow-lg transform hover:scale-105 transition-all'
          }, '🔊 Hear Word'),
          h('button', {
            onClick: function () { speak('Let me sound it out: ' + target.word.split('').join(', ')); },
            className: 'bg-purple-500 hover:bg-purple-600 text-white font-bold py-3 px-6 rounded-xl shadow-lg transform hover:scale-105 transition-all'
          }, '🎵 Sound It Out'),
          h('button', {
            onClick: function () {
              setFeedback('💡 ' + target.hint);
              speak(target.hint);
            },
            className: 'bg-yellow-400 hover:bg-yellow-500 text-gray-800 font-bold py-3 px-6 rounded-xl shadow-lg transform hover:scale-105 transition-all'
          }, '💡 Hint')
        ),
        h('div', {
          className: 'text-4xl font-bold text-green-600 min-h-16 flex items-center justify-center mb-4'
        }, typed || '___'),
        h('p', { className: 'text-gray-500 italic' }, 'Tap the letters below — or type them'),
        h(FeedbackLine, { text: feedback })
      ),

      h('div', { className: 'flex justify-center gap-4 mb-6 flex-wrap' },
        tiles.map(function (tile) {
          return h('button', {
            key: tile.id,
            onClick: function () { tapTile(tile.id); },
            disabled: tile.used,
            'aria-label': 'Letter ' + tile.letter,
            className: classNames(
              'w-20 h-20 text-4xl font-bold rounded-2xl shadow-lg transition-all',
              tile.used
                ? 'bg-gray-300 text-gray-500'
                : 'bg-gradient-to-br from-yellow-400 to-orange-500 text-white hover:scale-110'
            )
          }, tile.letter);
        })
      ),

      h('div', { className: 'flex gap-4' },
        h('button', {
          onClick: resetTiles,
          className: 'flex-1 bg-red-500 hover:bg-red-600 text-white font-bold py-4 px-6 rounded-2xl shadow-lg transform hover:scale-105 transition-all'
        }, '🔄 Reset'),
        h('button', {
          onClick: newWord,
          className: 'flex-1 bg-blue-500 hover:bg-blue-600 text-white font-bold py-4 px-6 rounded-2xl shadow-lg transform hover:scale-105 transition-all'
        }, '⏭️ New Word')
      )
    );
  }

  /* ================================================================== *
   * Game: Math Maze
   * ================================================================== */

  var MATH_LEVELS = 5;
  var QUESTIONS_PER_LEVEL = 10;

  function buildMathQuestion(level) {
    var a, b, c, operation, answer, hint;

    if (level === 1) {
      operation = '+';
      a = randomInt(1, 10);
      b = randomInt(1, 10);
      answer = a + b;
      hint = 'Try counting up from ' + a;
    } else if (level === 2) {
      operation = Math.random() > 0.5 ? '+' : '−';
      if (operation === '+') {
        a = randomInt(1, 15);
        b = randomInt(1, 15);
        answer = a + b;
        hint = 'Think: ' + a + ' plus ' + b + ' equals...';
      } else {
        a = randomInt(10, 30);
        b = randomInt(1, a);
        answer = a - b;
        hint = 'Start at ' + a + ' and take away ' + b;
      }
    } else if (level === 3) {
      operation = '+';
      a = randomInt(10, 30);
      b = randomInt(10, 30);
      c = randomInt(10, 30);
      answer = a + b + c;
      hint = 'Add ' + a + ' and ' + b + ' first, then add ' + c;
    } else if (level === 4) {
      operation = '×';
      a = randomInt(1, 10);
      b = randomInt(1, 10);
      answer = a * b;
      hint = a + ' groups of ' + b;
    } else {
      operation = pick(['+', '−', '×']);
      if (operation === '×') {
        a = randomInt(1, 12);
        b = randomInt(1, 12);
        answer = a * b;
        hint = 'Think of your multiplication tables';
      } else if (operation === '+') {
        a = randomInt(10, 50);
        b = randomInt(10, 50);
        answer = a + b;
        hint = 'Break it down: ' + Math.floor(a / 10) * 10 + ' + ' + Math.floor(b / 10) * 10 + ' first';
      } else {
        a = randomInt(20, 70);
        b = randomInt(1, a);
        answer = a - b;
        hint = 'Count back from ' + a;
      }
    }

    // Distractors near the answer. The attempt cap guarantees termination even
    // when the answer is small and few positive neighbours exist.
    var options = [answer];
    var attempts = 0;
    while (options.length < 4 && attempts < 200) {
      attempts += 1;
      var candidate = answer + randomInt(-7, 7);
      if (candidate > 0 && options.indexOf(candidate) === -1) options.push(candidate);
    }
    while (options.length < 4) {
      options.push(answer + options.length);
    }

    return {
      a: a, b: b, c: c,
      operation: operation,
      answer: answer,
      hint: hint,
      options: shuffle(options)
    };
  }

  function MathMaze(props) {
    var questionState = useState(function () { return buildMathQuestion(1); });
    var scoreState = useState(0);
    var progressState = useState(0);
    var levelState = useState(1);
    var statusState = useState('');
    var hintState = useState(false);
    var praiseState = useState('');

    var question = questionState[0], setQuestion = questionState[1];
    var score = scoreState[0], setScore = scoreState[1];
    var progress = progressState[0], setProgress = progressState[1];
    var level = levelState[0], setLevel = levelState[1];
    var status = statusState[0], setStatus = statusState[1];
    var showHint = hintState[0], setShowHint = hintState[1];
    // Held in state so the celebration text stays put across re-renders instead
    // of picking a different message on every paint.
    var praise = praiseState[0], setPraise = praiseState[1];

    var speak = props.speak;
    var timers = useTimers();
    // `status` is read by the next tap before React has re-rendered, so two
    // quick taps on the right answer both scored and both queued a new
    // question. The latch is synchronous.
    var answering = useLatch();
    var levelRef = useRef(1);
    var scoreRef = useRef(0);
    var progressRef = useRef(0);
    var totalSolvedState = useState(0);
    var totalSolved = totalSolvedState[0], setTotalSolved = totalSolvedState[1];

    useEffect(function () {
      speak('Solve the math problems to advance through the maze!');
    }, [speak]);

    function nextQuestion(forLevel) {
      setQuestion(buildMathQuestion(forLevel));
      setStatus('');
      setShowHint(false);
      setPraise('');
      answering.reset();
    }

    function answer(choice) {
      if (!answering.take()) return;

      if (choice !== question.answer) {
        setStatus('wrong');
        playWrongSound();
        speak(pick(ENCOURAGE));
        // A wrong answer reopens the same question rather than moving on.
        timers.after(function () {
          setStatus('');
          answering.reset();
        }, 1100);
        return;
      }

      var message = pick(PRAISE);
      var atLevel = levelRef.current;
      setPraise(message);
      setStatus('correct');
      scoreRef.current += 10 * atLevel;
      setScore(scoreRef.current);
      setTotalSolved(function (current) { return current + 1; });
      playCorrectSound();
      speak(message);
      logActivity('game', 'Math Maze level ' + atLevel + ' correct');

      var solved = progressRef.current + 1;
      if (solved >= QUESTIONS_PER_LEVEL && atLevel < MATH_LEVELS) {
        var nextLevel = atLevel + 1;
        progressRef.current = 0;
        levelRef.current = nextLevel;
        setProgress(0);
        timers.after(function () {
          setLevel(nextLevel);
          logActivity('game', 'Math Maze reached level ' + nextLevel);
          awardSticker('math-level', speak);
          speak('Level up! Ready for harder problems!');
          nextQuestion(nextLevel);
        }, 1500);
        return;
      }

      // The top level has no level 6 to reach, so its bar holds at full and the
      // running total becomes the thing that keeps moving.
      progressRef.current = Math.min(solved, QUESTIONS_PER_LEVEL);
      setProgress(progressRef.current);
      timers.after(function () { nextQuestion(atLevel); }, 1500);
    }

    var equation = question.c !== undefined && question.c !== null
      ? question.a + ' ' + question.operation + ' ' + question.b + ' ' + question.operation + ' ' + question.c
      : question.a + ' ' + question.operation + ' ' + question.b;

    return h(ActivityScreen, {
      title: '🔢 Math Maze',
      gradient: 'bg-gradient-to-br from-purple-400 via-pink-400 to-orange-400',
      width: 'max-w-4xl',
      onBack: props.onBack,
      badge: 'Score: ' + score
    },
      h('div', { className: 'bg-white rounded-2xl shadow-lg p-4 mb-6 text-center' },
        h('div', { className: 'flex items-center justify-center gap-4 flex-wrap' },
          h('span', { className: 'text-lg font-bold text-gray-700' }, 'Level ', level, ' of ', MATH_LEVELS),
          level >= MATH_LEVELS
            ? h('span', { className: 'text-sm text-gray-600' }, 'Top level · ', totalSolved, ' solved ⭐')
            : h('span', { className: 'text-sm text-gray-600' }, 'Progress: ', progress, '/', QUESTIONS_PER_LEVEL, ' ⭐')
        )
      ),

      h('div', {
        className: classNames(
          'rounded-3xl shadow-2xl p-8 mb-6 text-center transition-all',
          status === 'correct' ? 'bg-green-100' : status === 'wrong' ? 'bg-red-100' : 'bg-white'
        )
      },
        h('p', { className: 'text-2xl font-bold text-gray-700 mb-6' }, 'Solve this problem:'),
        h('div', { className: 'text-6xl font-bold text-purple-600 mb-8' }, equation, ' = ?'),
        showHint && !status ? h('div', {
          className: 'bg-yellow-100 border-4 border-yellow-400 rounded-2xl p-4 mb-4 bounce-in'
        }, h('p', { className: 'text-xl text-yellow-800 font-semibold' }, '💡 ', question.hint)) : null,
        status === 'correct' ? h('div', {
          role: 'status',
          className: 'text-3xl text-green-600 font-bold bounce-in'
        }, '✓ ', praise, ' 🎉') : null,
        status === 'wrong' ? h('div', {
          role: 'status',
          className: 'text-3xl text-red-600 font-bold bounce-in'
        }, '✗ Try Again!') : null
      ),

      !status ? h('div', { className: 'flex justify-center mb-6' },
        h('button', {
          onClick: function () {
            setShowHint(true);
            speak(question.hint);
          },
          className: 'bg-yellow-400 hover:bg-yellow-500 text-gray-800 font-bold py-3 px-8 rounded-2xl shadow-lg transform hover:scale-105 transition-all'
        }, '💡 Need a Hint?')
      ) : null,

      !status ? h('div', { className: 'grid grid-cols-2 gap-6' },
        question.options.map(function (option, index) {
          return h('button', {
            key: index,
            onClick: function () { answer(option); },
            className: 'game-card bg-gradient-to-br from-yellow-400 to-orange-500 text-white rounded-3xl shadow-2xl p-8 text-5xl font-bold hover:scale-105 transition-all'
          }, option);
        })
      ) : null
    );
  }

  /* ================================================================== *
   * Game: Rhythm Tapper
   * ================================================================== */

  var SHORT_GAP = 350;
  var LONG_GAP = 750;
  var GAP_BOUNDARY = 550;

  function RhythmTapper(props) {
    var gapsState = useState([]);
    var playingState = useState(false);
    var tapGapsState = useState(0);
    var roundState = useState(1);
    var messageState = useState('Press Play to hear the beat!');
    var pulseState = useState(false);

    var gaps = gapsState[0], setGaps = gapsState[1];
    var playing = playingState[0], setPlaying = playingState[1];
    // Taps registered so far this round, for the on-screen counter.
    var tapCount = tapGapsState[0], setTapCount = tapGapsState[1];
    var round = roundState[0], setRound = roundState[1];
    var message = messageState[0], setMessage = messageState[1];
    var pulse = pulseState[0], setPulse = pulseState[1];

    var speak = props.speak;
    var lastTapAt = useRef(null);
    var timers = useTimers();
    // Drumming is the one input in the app that is deliberately fast, so none
    // of it can be read from state: several taps land inside one React frame
    // and every one of them must be recorded.
    var tapGapsRef = useRef([]);
    var gapsRef = useRef([]);
    var playingRef = useRef(false);
    var roundRef = useRef(1);

    useEffect(function () {
      speak('Rhythm Tapper! Listen to the beat, then tap it back on the drum.');
    }, [speak]);

    function beat() {
      playTone(440, 120);
      setPulse(true);
      timers.after(function () { setPulse(false); }, 120);
    }

    function playBeat(sequence) {
      timers.clear();
      playingRef.current = true;
      tapGapsRef.current = [];
      gapsRef.current = sequence;
      lastTapAt.current = null;
      setPlaying(true);
      setTapCount(0);
      setMessage('Listen...');

      var offset = 300;
      var beats = sequence.length + 1;
      for (var i = 0; i < beats; i++) {
        timers.after(beat, offset);
        offset += sequence[i] || 0;
      }
      timers.after(function () {
        playingRef.current = false;
        setPlaying(false);
        setMessage('Your turn! Tap ' + beats + ' times.');
        speak('Your turn!');
      }, offset + 400);
    }

    function startRound() {
      var beats = Math.min(3 + Math.floor(roundRef.current / 2), 6);
      var sequence = [];
      for (var i = 0; i < beats - 1; i++) {
        sequence.push(Math.random() < 0.5 ? SHORT_GAP : LONG_GAP);
      }
      setGaps(sequence);
      playBeat(sequence);
    }

    function tap() {
      if (playingRef.current || gapsRef.current.length === 0) return;
      beat();

      var expected = gapsRef.current;
      var now = Date.now();
      var collected = tapGapsRef.current.slice();
      if (lastTapAt.current !== null) collected.push(now - lastTapAt.current);
      lastTapAt.current = now;
      tapGapsRef.current = collected;
      setTapCount(collected.length + 1);

      if (collected.length !== expected.length) return;

      // Judged on long-versus-short, not exact milliseconds — a six-year-old
      // will never reproduce precise timing, and shouldn't have to.
      var matched = collected.every(function (gap, index) {
        return (gap < GAP_BOUNDARY) === (expected[index] < GAP_BOUNDARY);
      });

      // Closing the round now stops a stray extra tap from being counted as the
      // first tap of a round that has not been played yet.
      gapsRef.current = [];
      var atRound = roundRef.current;

      timers.after(function () {
        if (matched) {
          setMessage('🎉 ' + pick(PRAISE));
          playCorrectSound();
          speak(pick(PRAISE) + ' You matched the beat!');
          logActivity('game', 'Rhythm Tapper round ' + atRound);
          if (atRound >= 3) awardSticker('rhythm-win', speak);
          roundRef.current = atRound + 1;
          setRound(atRound + 1);
        } else {
          setMessage('🥁 ' + pick(ENCOURAGE));
          playWrongSound();
          speak(pick(ENCOURAGE) + ' Listen for the long and short gaps.');
        }
        setGaps([]);
        lastTapAt.current = null;
      }, 250);
    }

    var drumIdle = playing || gaps.length === 0;

    return h(ActivityScreen, {
      title: '🥁 Rhythm Tapper',
      gradient: 'bg-gradient-to-br from-rose-400 via-orange-400 to-amber-400',
      width: 'max-w-2xl',
      onBack: props.onBack,
      badge: 'Round ' + round
    },
      h(Card, { className: 'text-center' },
        h('p', {
          role: 'status',
          className: 'text-2xl font-bold text-gray-800 mb-2 min-h-[4rem]'
        }, message),
        // Counting the taps back tells a child who lost their place that the
        // drum did register them, instead of leaving them guessing.
        !playing && gaps.length > 0
          ? h('p', { className: 'text-gray-500 mb-4 font-bold' },
            tapCount, ' of ', gaps.length + 1, ' taps')
          : h('div', { className: 'mb-4' }),
        h('button', {
          onClick: tap,
          disabled: drumIdle,
          'aria-label': 'Drum pad. Tap to repeat the beat.',
          className: classNames(
            'w-56 h-56 rounded-full mx-auto shadow-2xl transition-transform duration-75 flex items-center justify-center text-8xl',
            pulse ? 'scale-110 bg-amber-300' : 'bg-amber-200',
            drumIdle ? 'opacity-50' : 'active:scale-95'
          )
        }, '🥁'),
        h('div', { className: 'mt-8' },
          h('button', {
            onClick: startRound,
            disabled: playing,
            className: 'bg-gradient-to-r from-rose-500 to-orange-500 text-white text-xl font-bold py-4 px-10 rounded-full shadow-lg disabled:opacity-50'
          }, gaps.length === 0 ? '▶️ Play the Beat' : '🔁 Hear It Again')
        ),
        h('p', { className: 'text-gray-500 mt-4 text-sm' },
          'Tip: some gaps are short, some are long. Copy the spacing!')
      )
    );
  }

  /* ================================================================== *
   * Game: Story Order
   * ================================================================== */

  var STORY_SEQUENCES = [
    {
      title: 'Planting a Sunflower',
      steps: [
        { icon: '🌱', text: 'Plant the seed in soil' },
        { icon: '💧', text: 'Water it every day' },
        { icon: '☀️', text: 'The sun helps it grow' },
        { icon: '🌻', text: 'A sunflower blooms!' }
      ]
    },
    {
      title: 'Baking Cookies',
      steps: [
        { icon: '🥣', text: 'Mix the dough' },
        { icon: '🍪', text: 'Scoop it onto the tray' },
        { icon: '🔥', text: 'Bake in the oven' },
        { icon: '😋', text: 'Share and eat them' }
      ]
    },
    {
      title: 'A Rainy Day',
      steps: [
        { icon: '☁️', text: 'Clouds fill the sky' },
        { icon: '🌧️', text: 'Rain starts to fall' },
        { icon: '☂️', text: 'Everyone opens umbrellas' },
        { icon: '🌈', text: 'A rainbow appears' }
      ]
    },
    {
      title: 'The Butterfly',
      steps: [
        { icon: '🥚', text: 'A tiny egg on a leaf' },
        { icon: '🐛', text: 'A caterpillar hatches' },
        { icon: '🛡️', text: 'It makes a chrysalis' },
        { icon: '🦋', text: 'A butterfly flies away' }
      ]
    },
    {
      title: 'Building a Snowman',
      steps: [
        { icon: '❄️', text: 'Snow covers the yard' },
        { icon: '⚪', text: 'Roll three big snowballs' },
        { icon: '🥕', text: 'Add a carrot nose' },
        { icon: '⛄', text: 'The snowman is done!' }
      ]
    },
    {
      title: 'From Chick to Hen',
      steps: [
        { icon: '🥚', text: 'A hen lays an egg' },
        { icon: '🐣', text: 'A chick pecks its way out' },
        { icon: '🐥', text: 'The chick grows feathers' },
        { icon: '🐔', text: 'It becomes a grown hen' }
      ]
    },
    {
      title: 'Posting a Letter',
      steps: [
        { icon: '✏️', text: 'Write the letter' },
        { icon: '✉️', text: 'Fold it into an envelope' },
        { icon: '📮', text: 'Drop it in the postbox' },
        { icon: '📬', text: 'It arrives at the door' }
      ]
    },
    {
      title: 'Where Rain Comes From',
      steps: [
        { icon: '🌊', text: 'The sun warms the sea' },
        { icon: '💨', text: 'Water rises as invisible vapour' },
        { icon: '☁️', text: 'It cools and forms clouds' },
        { icon: '🌧️', text: 'The clouds drop rain again' }
      ]
    },
    {
      title: 'Brushing Your Teeth',
      steps: [
        { icon: '🪥', text: 'Put paste on the brush' },
        { icon: '😬', text: 'Brush every tooth' },
        { icon: '🚰', text: 'Rinse with water' },
        { icon: '✨', text: 'A clean, shiny smile' }
      ]
    }
  ];

  function StoryOrder(props) {
    var indexState = useState(function () { return randomInt(0, STORY_SEQUENCES.length - 1); });
    var shuffledState = useState([]);
    var chosenState = useState([]);
    var messageState = useState('');

    var storyIndex = indexState[0], setStoryIndex = indexState[1];
    var shuffled = shuffledState[0], setShuffled = shuffledState[1];
    var chosen = chosenState[0], setChosen = chosenState[1];
    var message = messageState[0], setMessage = messageState[1];

    var speak = props.speak;
    var story = STORY_SEQUENCES[storyIndex];
    // Two tiles tapped in one frame both saw the same `chosen`, so the second
    // was judged against the first one's position and marked wrong even when
    // the child had the order right.
    var chosenRef = useRef([]);
    var doneRef = useRef(false);
    var wrongRef = useRef(0);

    var restart = useCallback(function (index) {
      var entry = STORY_SEQUENCES[index];
      chosenRef.current = [];
      doneRef.current = false;
      wrongRef.current = 0;
      setShuffled(shuffle(entry.steps.map(function (step, i) { return i; })));
      setChosen([]);
      setMessage('');
      speak('Put the story in order: ' + entry.title);
    }, [speak]);

    useEffect(function () {
      restart(storyIndex);
    }, [storyIndex, restart]);

    function choose(stepIndex) {
      if (doneRef.current || chosenRef.current.indexOf(stepIndex) !== -1) return;

      if (stepIndex !== chosenRef.current.length) {
        playWrongSound();
        var misses = wrongRef.current + 1;
        wrongRef.current = misses;
        if (misses >= 2) {
          setMessage('💡 Hint: what happens first? Look for the very beginning.');
          speak('Hint. Think about what happens at the very beginning.');
        } else {
          var nudge = pick(ENCOURAGE);
          setMessage(nudge);
          speak(nudge);
        }
        return;
      }

      var next = chosenRef.current.concat([stepIndex]);
      chosenRef.current = next;
      setChosen(next);
      playTone(523, 150);
      speak(story.steps[stepIndex].text);

      if (next.length === story.steps.length) {
        doneRef.current = true;
        setMessage('🎉 ' + pick(PRAISE) + ' You told the whole story!');
        logActivity('game', 'Story Order: ' + story.title);
        awardSticker('sequence-win', speak);
      }
    }

    return h(ActivityScreen, {
      title: '📚 Story Order',
      gradient: 'bg-gradient-to-br from-sky-400 via-indigo-400 to-purple-500',
      onBack: props.onBack
    },
      h(Card, null,
        h('h3', { className: 'text-2xl font-bold text-center text-gray-800 mb-2' }, story.title),
        h('p', { className: 'text-center text-gray-500 mb-6' }, 'Tap the pictures in the right order'),
        h('div', { className: 'grid grid-cols-2 gap-4 mb-6' },
          shuffled.map(function (stepIndex) {
            var placed = chosen.indexOf(stepIndex) !== -1;
            var position = chosen.indexOf(stepIndex) + 1;
            return h('button', {
              key: stepIndex,
              onClick: function () { choose(stepIndex); },
              'aria-label': story.steps[stepIndex].text,
              className: classNames(
                'rounded-2xl p-5 text-center transition-transform active:scale-95 border-4',
                placed ? 'bg-green-100 border-green-400' : 'bg-gray-100 border-transparent'
              )
            },
              h('div', { className: 'text-6xl' }, story.steps[stepIndex].icon),
              h('p', { className: 'mt-2 font-bold text-gray-700 text-sm' }, story.steps[stepIndex].text),
              placed ? h('p', { className: 'text-green-600 font-bold mt-1' }, '#', position) : null
            );
          })
        ),
        h(FeedbackLine, { text: message }),
        h('div', { className: 'flex gap-3 justify-center flex-wrap mt-4' },
          h('button', {
            onClick: function () { restart(storyIndex); },
            className: 'bg-gray-200 text-gray-700 font-bold py-3 px-6 rounded-full'
          }, '🔄 Restart'),
          h('button', {
            onClick: function () { setStoryIndex((storyIndex + 1) % STORY_SEQUENCES.length); },
            className: 'bg-gradient-to-r from-indigo-500 to-purple-500 text-white font-bold py-3 px-6 rounded-full shadow-lg'
          }, '➡️ New Story')
        )
      )
    );
  }

  /* ================================================================== *
   * Game: Odd One Out
   * ================================================================== */

  var ODD_PUZZLES = [
    { items: ['🍎', '🍌', '🍇', '🚗'], odd: 3, why: 'Three are fruit. A car is not!' },
    { items: ['🐶', '🐱', '🐰', '🌳'], odd: 3, why: 'Three are animals. A tree is a plant.' },
    { items: ['⚽', '🏀', '🎾', '🥕'], odd: 3, why: 'Three are balls for sports. A carrot is food.' },
    { items: ['🚌', '✈️', '🚲', '🍕'], odd: 3, why: 'Three take you places. Pizza you eat!' },
    { items: ['☀️', '🌙', '⭐', '👟'], odd: 3, why: 'Three are in the sky. A shoe is not.' },
    { items: ['🐟', '🐬', '🐳', '🦁'], odd: 3, why: 'Three live in water. A lion lives on land.' },
    { items: ['✏️', '📕', '✂️', '🍦'], odd: 3, why: 'Three are school supplies. Ice cream is a treat.' },
    { items: ['🌧️', '❄️', '⛈️', '🎈'], odd: 3, why: 'Three are weather. A balloon is a toy.' },
    { items: ['🥁', '🎸', '🎺', '🪑'], odd: 3, why: 'Three make music. A chair is furniture.' },
    { items: ['🧦', '👕', '🧥', '🥑'], odd: 3, why: 'Three are clothes. An avocado is food.' },
    { items: ['🌻', '🌷', '🌹', '🐝'], odd: 3, why: 'Three are flowers. A bee is an insect.' },
    { items: ['🍳', '🥄', '🍴', '📚'], odd: 3, why: 'Three belong in a kitchen. A book belongs on a shelf.' },
    { items: ['🏊', '🚴', '🏃', '😴'], odd: 3, why: 'Three are exercise. Sleeping is resting.' },
    { items: ['🐝', '🦋', '🐞', '🐘'], odd: 3, why: 'Three are insects. An elephant is a big mammal.' },
    { items: ['🔺', '⬜', '⭕', '🐧'], odd: 3, why: 'Three are shapes. A penguin is a bird.' },
    { items: ['🦷', '👁️', '👂', '🪑'], odd: 3, why: 'Three are parts of your body. A chair is furniture.' }
  ];

  // Said instead of the real explanation on the first miss, so a hint nudges
  // the child toward the rule rather than handing over the answer.
  var ODD_HINTS = [
    'Three of them belong to the same group. What group is it?',
    'Try saying each one out loud. Which one feels different?',
    'Think about where you would find each one.',
    'Three of them go together. Point at those three first.'
  ];

  function OddOneOut(props) {
    var puzzlesState = useState(function () { return shuffle(ODD_PUZZLES).slice(0, 8); });
    var indexState = useState(0);
    var orderState = useState(function () { return shuffle([0, 1, 2, 3]); });
    var correctState = useState(0);
    var messageState = useState('');

    var puzzles = puzzlesState[0];
    var index = indexState[0], setIndex = indexState[1];
    var order = orderState[0], setOrder = orderState[1];
    var correct = correctState[0], setCorrect = correctState[1];
    var message = messageState[0], setMessage = messageState[1];

    var speak = props.speak;
    var puzzle = puzzles[index];
    var answering = useLatch();
    var correctRef = useRef(0);
    var wrongRef = useRef(0);

    useEffect(function () {
      speak('Odd One Out! Three things go together and one does not. Which one is the odd one?');
    }, [speak]);

    function choose(itemIndex) {
      if (itemIndex === puzzle.odd) {
        if (!answering.take()) return;
        playCorrectSound();
        var nextCorrect = correctRef.current + 1;
        correctRef.current = nextCorrect;
        setCorrect(nextCorrect);
        setMessage('✅ ' + pick(PRAISE) + ' ' + puzzle.why);
        speak(pick(PRAISE) + ' ' + puzzle.why);
        logActivity('game', 'Odd One Out correct');
        if (nextCorrect >= 5) awardSticker('odd-win', speak);
        return;
      }

      if (answering.shown) return;
      playWrongSound();
      var misses = wrongRef.current + 1;
      wrongRef.current = misses;
      if (misses >= 2) {
        var hint = pick(ODD_HINTS);
        setMessage('💡 ' + hint);
        speak('Hint. ' + hint);
      } else {
        var nudge = pick(ENCOURAGE);
        setMessage(nudge);
        speak(nudge);
      }
    }

    function nextPuzzle() {
      wrongRef.current = 0;
      answering.reset();
      setIndex((index + 1) % puzzles.length);
      setOrder(shuffle([0, 1, 2, 3]));
      setMessage('');
      speak('Which one does not belong?');
    }

    return h(ActivityScreen, {
      title: '🔍 Odd One Out',
      gradient: 'bg-gradient-to-br from-teal-400 via-emerald-400 to-lime-400',
      width: 'max-w-2xl',
      onBack: props.onBack,
      badge: '⭐ ' + correct
    },
      h(Card, null,
        h('p', { className: 'text-center text-2xl font-bold text-gray-800 mb-6' }, 'Which one does not belong?'),
        h('div', { className: 'grid grid-cols-2 gap-4' },
          order.map(function (itemIndex) {
            return h('button', {
              key: itemIndex,
              onClick: function () { choose(itemIndex); },
              'aria-label': 'Choice ' + (itemIndex + 1),
              className: classNames(
                'rounded-2xl p-8 text-7xl transition-transform active:scale-95 border-4',
                answering.shown && itemIndex === puzzle.odd
                  ? 'bg-green-200 border-green-500'
                  : 'bg-gray-100 border-transparent'
              )
            }, puzzle.items[itemIndex]);
          })
        ),
        h(FeedbackLine, { text: message }),
        h('div', { className: 'flex gap-3 justify-center mt-6 flex-wrap' },
          h('button', {
            onClick: function () {
              // Deliberately a nudge, not the reason. The old hint printed the
              // first sentence of the explanation ("Three are fruit"), which
              // told the child the answer outright.
              var hint = pick(ODD_HINTS);
              setMessage('💡 ' + hint);
              speak(hint);
            },
            className: 'bg-yellow-400 text-gray-800 font-bold py-3 px-6 rounded-full shadow'
          }, '💡 Hint'),
          h('button', {
            onClick: nextPuzzle,
            className: 'bg-gradient-to-r from-teal-500 to-emerald-500 text-white font-bold py-3 px-6 rounded-full shadow-lg'
          }, '➡️ Next')
        )
      )
    );
  }

  /* ================================================================== *
   * Game: Pattern Party
   * ================================================================== */

  var PATTERN_SYMBOLS = [
    '🍎', '🍌', '🍇', '🐶', '🐱', '⭐', '🌙', '🔴', '🔵', '🟡',
    '🌸', '🌻', '🚗', '🚌', '❤️', '💛', '🐟', '🦋', '⚽', '🎈'
  ];

  // The shapes a pattern can take, written as symbol slots: [0,1] is ABAB,
  // [0,0,1] is AABAAB, and so on.
  var PATTERN_SHAPES = [[0, 1], [0, 0, 1], [0, 1, 1], [0, 1, 2]];

  function buildPatternRound() {
    var shape = pick(PATTERN_SHAPES);
    var distinct = Math.max.apply(null, shape) + 1;
    var symbols = shuffle(PATTERN_SYMBOLS).slice(0, distinct);

    var length = 7;
    var sequence = [];
    for (var i = 0; i < length; i++) {
      sequence.push(symbols[shape[i % shape.length]]);
    }

    var answer = sequence[length - 1];
    var options = symbols.slice();
    var guard = 0;
    while (options.length < 4 && guard < 100) {
      guard += 1;
      var extra = pick(PATTERN_SYMBOLS);
      if (options.indexOf(extra) === -1) options.push(extra);
    }

    return {
      shown: sequence.slice(0, length - 1),
      answer: answer,
      options: shuffle(options.slice(0, 4))
    };
  }

  function PatternParty(props) {
    var roundState = useState(buildPatternRound);
    var solvedState = useState(0);
    var messageState = useState('');

    var round = roundState[0], setRound = roundState[1];
    var solved = solvedState[0], setSolved = solvedState[1];
    var message = messageState[0], setMessage = messageState[1];

    var speak = props.speak;
    var timers = useTimers();
    var answering = useLatch();
    var solvedRef = useRef(0);

    useEffect(function () {
      speak('Pattern Party! Look at the pattern and pick what comes next.');
    }, [speak]);

    function choose(symbol) {
      if (symbol !== round.answer) {
        if (answering.shown) return;
        playWrongSound();
        var nudge = pick(ENCOURAGE);
        setMessage(nudge + ' Say the pattern out loud as you point.');
        speak(nudge);
        return;
      }

      if (!answering.take()) return;
      playCorrectSound();
      var count = solvedRef.current + 1;
      solvedRef.current = count;
      setSolved(count);
      setMessage('🎉 ' + pick(PRAISE) + ' The pattern keeps repeating!');
      speak(pick(PRAISE) + ' You found the pattern!');
      logActivity('game', 'Pattern Party solved');
      if (count >= 5) awardSticker('pattern-win', speak);

      timers.after(function () {
        setRound(buildPatternRound());
        answering.reset();
        setMessage('');
      }, 1800);
    }

    return h(ActivityScreen, {
      title: '🧩 Pattern Party',
      gradient: 'bg-gradient-to-br from-amber-400 via-pink-400 to-purple-500',
      width: 'max-w-2xl',
      onBack: props.onBack,
      badge: '⭐ ' + solved
    },
      h(Card, null,
        h('p', { className: 'text-center text-2xl font-bold text-gray-800 mb-6' }, 'What comes next?'),
        h('div', {
          className: 'flex items-center justify-center gap-2 flex-wrap bg-gray-50 rounded-2xl p-4 mb-6'
        },
          round.shown.map(function (symbol, index) {
            return h('span', { key: index, className: 'text-5xl' }, symbol);
          }),
          h('span', {
            'aria-label': 'missing piece',
            className: 'text-5xl text-gray-400 border-4 border-purple-300 rounded-2xl px-4'
          }, '?')
        ),
        h('div', { className: 'grid grid-cols-4 gap-3' },
          round.options.map(function (symbol, index) {
            return h('button', {
              key: index,
              onClick: function () { choose(symbol); },
              'aria-label': 'Choose ' + symbol,
              className: classNames(
                'rounded-2xl p-4 text-5xl transition-transform active:scale-95 border-4',
                answering.shown && symbol === round.answer
                  ? 'bg-green-200 border-green-500'
                  : 'bg-gray-100 border-transparent'
              )
            }, symbol);
          })
        ),
        h(FeedbackLine, { text: message })
      )
    );
  }

  /* ================================================================== *
   * Game: Clock Stop
   * ================================================================== */

  function formatClockTime(hour, minute) {
    return hour + ':' + (minute < 10 ? '0' + minute : String(minute));
  }

  /**
   * How a person would say the time, which is the thing this game is actually
   * teaching. Read out as digits it came through as "It's 3 25", which is not
   * how anyone tells a child the time and taught the wrong phrasing.
   */
  function spokenClockTime(hour, minute) {
    var nextHour = hour === 12 ? 1 : hour + 1;
    if (minute === 0) return hour + " o'clock";
    if (minute === 15) return 'quarter past ' + hour;
    if (minute === 30) return 'half past ' + hour;
    if (minute === 45) return 'quarter to ' + nextHour;
    if (minute < 30) return minute + ' minutes past ' + hour;
    return (60 - minute) + ' minutes to ' + nextHour;
  }

  function buildClockRound(solved) {
    // Start with o'clock and half past, then quarters, then five-minute steps.
    var minuteChoices;
    if (solved < 3) minuteChoices = [0, 30];
    else if (solved < 6) minuteChoices = [0, 15, 30, 45];
    else minuteChoices = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

    var hour = randomInt(1, 12);
    var minute = pick(minuteChoices);
    var answer = formatClockTime(hour, minute);

    var options = [answer];
    var guard = 0;
    while (options.length < 4 && guard < 200) {
      guard += 1;
      var otherHour = hour;
      var otherMinute = minute;
      if (Math.random() < 0.5) {
        otherHour = randomInt(1, 12);
      } else {
        otherMinute = pick(minuteChoices);
      }
      var candidate = formatClockTime(otherHour, otherMinute);
      if (options.indexOf(candidate) === -1) options.push(candidate);
    }

    return { hour: hour, minute: minute, answer: answer, options: shuffle(options) };
  }

  /** A plain analog clock face drawn as SVG — no image assets to load. */
  function ClockFace(props) {
    var size = 260;
    var center = size / 2;

    var numerals = [];
    for (var i = 1; i <= 12; i++) {
      var angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
      numerals.push(h('text', {
        key: 'n' + i,
        x: center + Math.cos(angle) * (center - 32),
        y: center + Math.sin(angle) * (center - 32) + 8,
        textAnchor: 'middle',
        fontSize: '22',
        fontWeight: 'bold',
        fill: '#374151'
      }, String(i)));
    }

    var minuteAngle = (props.minute / 60) * Math.PI * 2 - Math.PI / 2;
    var hourAngle = (((props.hour % 12) + props.minute / 60) / 12) * Math.PI * 2 - Math.PI / 2;

    return h('svg', {
      viewBox: '0 0 ' + size + ' ' + size,
      width: size,
      height: size,
      role: 'img',
      'aria-label': 'A clock face',
      className: 'mx-auto'
    },
      h('circle', {
        cx: center, cy: center, r: center - 6,
        fill: '#FFFFFF', stroke: '#6366F1', strokeWidth: '8'
      }),
      numerals,
      h('line', {
        x1: center, y1: center,
        x2: center + Math.cos(hourAngle) * (center - 95),
        y2: center + Math.sin(hourAngle) * (center - 95),
        stroke: '#1F2937', strokeWidth: '10', strokeLinecap: 'round'
      }),
      h('line', {
        x1: center, y1: center,
        x2: center + Math.cos(minuteAngle) * (center - 55),
        y2: center + Math.sin(minuteAngle) * (center - 55),
        stroke: '#7C3AED', strokeWidth: '6', strokeLinecap: 'round'
      }),
      h('circle', { cx: center, cy: center, r: '9', fill: '#1F2937' })
    );
  }

  function ClockStop(props) {
    var solvedState = useState(0);
    var roundState = useState(function () { return buildClockRound(0); });
    var messageState = useState('');

    var solved = solvedState[0], setSolved = solvedState[1];
    var round = roundState[0], setRound = roundState[1];
    var message = messageState[0], setMessage = messageState[1];

    var speak = props.speak;
    var timers = useTimers();
    var answering = useLatch();
    var solvedRef = useRef(0);

    useEffect(function () {
      speak('Clock Stop! Look at the clock and pick the right time.');
    }, [speak]);

    function choose(option) {
      if (option !== round.answer) {
        if (answering.shown) return;
        playWrongSound();
        var nudge = pick(ENCOURAGE);
        setMessage(nudge + ' The short hand is the hour.');
        speak(nudge + ' The short hand tells the hour.');
        return;
      }

      if (!answering.take()) return;
      playCorrectSound();
      var count = solvedRef.current + 1;
      solvedRef.current = count;
      setSolved(count);
      var spoken = spokenClockTime(round.hour, round.minute);
      setMessage('🎉 ' + pick(PRAISE) + " It's " + round.answer + ' — ' + spoken + '.');
      speak(pick(PRAISE) + " It's " + spoken + '.');
      logActivity('game', 'Clock Stop solved');
      if (count >= 5) awardSticker('clock-win', speak);

      timers.after(function () {
        setRound(buildClockRound(count));
        answering.reset();
        setMessage('');
      }, 1800);
    }

    return h(ActivityScreen, {
      title: '⏰ Clock Stop',
      gradient: 'bg-gradient-to-br from-sky-400 via-blue-400 to-indigo-500',
      width: 'max-w-2xl',
      onBack: props.onBack,
      badge: '⭐ ' + solved
    },
      h(Card, null,
        h('p', { className: 'text-center text-2xl font-bold text-gray-800 mb-4' }, 'What time is it?'),
        h('div', { className: 'mb-6' },
          h(ClockFace, { hour: round.hour, minute: round.minute })
        ),
        h('div', { className: 'grid grid-cols-2 gap-4' },
          round.options.map(function (option, index) {
            return h('button', {
              key: index,
              onClick: function () { choose(option); },
              className: classNames(
                'rounded-2xl py-4 px-4 text-3xl font-bold transition-transform active:scale-95 border-4',
                answering.shown && option === round.answer
                  ? 'bg-green-200 border-green-500 text-green-800'
                  : 'bg-gray-100 border-transparent text-gray-800'
              )
            }, option);
          })
        ),
        h(FeedbackLine, { text: message })
      )
    );
  }

  /* ================================================================== *
   * Game: Rhyme Time
   * ================================================================== */

  var RHYME_ROUNDS = [
    { word: 'cat', icon: '🐱', rhyme: { word: 'hat', icon: '🎩' }, others: [{ word: 'dog', icon: '🐶' }, { word: 'sun', icon: '☀️' }, { word: 'bus', icon: '🚌' }] },
    { word: 'star', icon: '⭐', rhyme: { word: 'car', icon: '🚗' }, others: [{ word: 'moon', icon: '🌙' }, { word: 'tree', icon: '🌳' }, { word: 'fish', icon: '🐟' }] },
    { word: 'bee', icon: '🐝', rhyme: { word: 'tree', icon: '🌳' }, others: [{ word: 'ant', icon: '🐜' }, { word: 'sun', icon: '☀️' }, { word: 'cup', icon: '🥤' }] },
    { word: 'frog', icon: '🐸', rhyme: { word: 'dog', icon: '🐶' }, others: [{ word: 'fish', icon: '🐟' }, { word: 'bird', icon: '🐦' }, { word: 'cake', icon: '🍰' }] },
    { word: 'cake', icon: '🍰', rhyme: { word: 'snake', icon: '🐍' }, others: [{ word: 'pie', icon: '🥧' }, { word: 'milk', icon: '🥛' }, { word: 'book', icon: '📕' }] },
    { word: 'moon', icon: '🌙', rhyme: { word: 'spoon', icon: '🥄' }, others: [{ word: 'star', icon: '⭐' }, { word: 'sun', icon: '☀️' }, { word: 'cloud', icon: '☁️' }] },
    { word: 'house', icon: '🏠', rhyme: { word: 'mouse', icon: '🐭' }, others: [{ word: 'door', icon: '🚪' }, { word: 'tree', icon: '🌳' }, { word: 'chair', icon: '🪑' }] },
    { word: 'bear', icon: '🐻', rhyme: { word: 'chair', icon: '🪑' }, others: [{ word: 'fox', icon: '🦊' }, { word: 'ball', icon: '⚽' }, { word: 'shoe', icon: '👟' }] },
    { word: 'fish', icon: '🐟', rhyme: { word: 'dish', icon: '🍽️' }, others: [{ word: 'bird', icon: '🐦' }, { word: 'hand', icon: '✋' }, { word: 'sock', icon: '🧦' }] },
    { word: 'rain', icon: '🌧️', rhyme: { word: 'train', icon: '🚂' }, others: [{ word: 'snow', icon: '❄️' }, { word: 'cloud', icon: '☁️' }, { word: 'boat', icon: '⛵' }] }
  ];

  function RhymeTime(props) {
    var orderState = useState(function () {
      return shuffle(RHYME_ROUNDS.map(function (entry, i) { return i; }));
    });
    var positionState = useState(0);
    var choicesState = useState([]);
    var solvedState = useState(0);
    var messageState = useState('');

    var order = orderState[0];
    var position = positionState[0], setPosition = positionState[1];
    var choices = choicesState[0], setChoices = choicesState[1];
    var solved = solvedState[0], setSolved = solvedState[1];
    var message = messageState[0], setMessage = messageState[1];

    var speak = props.speak;
    var timers = useTimers();
    var answering = useLatch();
    var solvedRef = useRef(0);
    var round = RHYME_ROUNDS[order[position]];

    // Reshuffle the four answer tiles whenever the round changes.
    useEffect(function () {
      setChoices(shuffle([round.rhyme].concat(round.others)));
      answering.reset();
      setMessage('');
      speak('Which word rhymes with ' + round.word + '?');
      // answering.reset only touches a ref and a setter, both stable.
      // eslint-disable-next-line
    }, [round, speak]);

    function choose(choice) {
      if (choice.word !== round.rhyme.word) {
        if (answering.shown) return;
        playWrongSound();
        var nudge = pick(ENCOURAGE);
        setMessage(nudge + ' Listen to the ending sound.');
        speak(nudge + ' Listen to how the word ends.');
        return;
      }

      if (!answering.take()) return;
      playCorrectSound();
      var count = solvedRef.current + 1;
      solvedRef.current = count;
      setSolved(count);
      setMessage('🎉 ' + round.word + ' and ' + round.rhyme.word + ' rhyme!');
      speak(pick(PRAISE) + ' ' + round.word + ' and ' + round.rhyme.word + ' rhyme.');
      logActivity('game', 'Rhyme Time solved');
      if (count >= 5) awardSticker('rhyme-win', speak);

      timers.after(function () {
        setPosition(function (current) { return (current + 1) % order.length; });
      }, 2000);
    }

    return h(ActivityScreen, {
      title: '🎤 Rhyme Time',
      gradient: 'bg-gradient-to-br from-rose-400 via-purple-400 to-indigo-500',
      width: 'max-w-2xl',
      onBack: props.onBack,
      badge: '⭐ ' + solved
    },
      h(Card, null,
        h('p', { className: 'text-center text-2xl font-bold text-gray-800 mb-4' }, 'Which word rhymes?'),
        h('div', { className: 'bg-purple-50 rounded-2xl p-6 mb-6 text-center' },
          h('div', { className: 'text-7xl mb-2' }, round.icon),
          h('p', { className: 'text-3xl font-bold text-purple-600' }, round.word),
          h('button', {
            onClick: function () { speak(round.word); },
            className: 'mt-4 bg-purple-500 hover:bg-purple-600 text-white font-bold py-2 px-6 rounded-full shadow'
          }, '🔊 Hear it again')
        ),
        h('div', { className: 'grid grid-cols-2 gap-4' },
          choices.map(function (choice) {
            return h('button', {
              key: choice.word,
              onClick: function () { choose(choice); },
              'aria-label': choice.word,
              className: classNames(
                'rounded-2xl p-4 text-center transition-transform active:scale-95 border-4',
                answering.shown && choice.word === round.rhyme.word
                  ? 'bg-green-200 border-green-500'
                  : 'bg-gray-100 border-transparent'
              )
            },
              h('div', { className: 'text-6xl' }, choice.icon),
              h('p', { className: 'mt-2 font-bold text-gray-700 text-lg' }, choice.word)
            );
          })
        ),
        h(FeedbackLine, { text: message })
      )
    );
  }

  /* ================================================================== *
   * Screen: sticker shelf
   * ================================================================== */

  function StickerShelf(props) {
    var owned = earnedStickers();
    var all = Object.keys(STICKERS);
    var speak = props.speak;
    var ownedCount = owned.length;

    useEffect(function () {
      speak(ownedCount === 0
        ? 'Your sticker shelf is empty. Play games to earn stickers!'
        : 'You have ' + ownedCount + ' stickers so far. Keep going!');
    }, [speak, ownedCount]);

    return h(ActivityScreen, {
      title: '⭐ My Stickers',
      gradient: 'bg-gradient-to-br from-amber-300 via-orange-300 to-rose-300',
      onBack: props.onBack
    },
      h(Card, null,
        h('p', { className: 'text-center text-xl text-gray-700 mb-6 font-bold' },
          ownedCount, ' of ', all.length, ' collected'),
        h('div', { className: 'grid grid-cols-3 gap-4' },
          all.map(function (id) {
            var have = owned.indexOf(id) !== -1;
            return h('div', {
              key: id,
              className: classNames('rounded-2xl p-4 text-center', have ? 'bg-yellow-100' : 'bg-gray-100')
            },
              h('div', {
                className: classNames('text-5xl', have ? '' : 'opacity-20 grayscale')
              }, STICKERS[id].icon),
              h('p', {
                className: classNames('mt-2 font-bold text-sm', have ? 'text-gray-800' : 'text-gray-400')
              }, have ? STICKERS[id].label : 'Locked')
            );
          })
        )
      )
    );
  }

  /* ------------------------------------------------------------------ *
   * The games registry — the menu and the router both read from this, so
   * adding a game means adding one entry and nothing else.
   * ------------------------------------------------------------------ */

  var GAMES = [
    { id: 'memory-match', icon: '🃏', title: 'Memory Match', color: 'from-pink-400 to-pink-600', Screen: MemoryMatch },
    { id: 'color-simon', icon: '🎵', title: 'Color Simon', color: 'from-blue-400 to-blue-600', Screen: ColorSimon },
    { id: 'word-builder', icon: '📝', title: 'Word Builder', color: 'from-green-400 to-green-600', Screen: WordBuilder },
    { id: 'math-maze', icon: '🔢', title: 'Math Maze', color: 'from-purple-400 to-purple-600', Screen: MathMaze },
    { id: 'rhythm-tapper', icon: '🥁', title: 'Rhythm Tapper', color: 'from-rose-400 to-orange-500', Screen: RhythmTapper },
    { id: 'story-order', icon: '📚', title: 'Story Order', color: 'from-indigo-400 to-purple-600', Screen: StoryOrder },
    { id: 'odd-one-out', icon: '🔍', title: 'Odd One Out', color: 'from-teal-400 to-emerald-600', Screen: OddOneOut },
    { id: 'pattern-party', icon: '🧩', title: 'Pattern Party', color: 'from-amber-400 to-pink-500', Screen: PatternParty },
    { id: 'clock-stop', icon: '⏰', title: 'Clock Stop', color: 'from-sky-400 to-blue-600', Screen: ClockStop },
    { id: 'rhyme-time', icon: '🎤', title: 'Rhyme Time', color: 'from-rose-400 to-purple-600', Screen: RhymeTime }
  ];

  function GamesMenu(props) {
    var speak = props.speak;

    useEffect(function () {
      speak("Choose a game to play! They're all super fun!");
    }, [speak]);

    var tiles = GAMES.concat([
      { id: 'stickers', icon: '⭐', title: 'My Stickers', color: 'from-amber-400 to-yellow-500' }
    ]);

    return h('div', {
      className: 'min-h-screen bg-gradient-to-br from-green-400 via-blue-400 to-purple-500 p-6'
    },
      h('div', { className: 'max-w-4xl mx-auto' },
        h('div', { className: 'flex items-center justify-between mb-8 gap-3' },
          h(BackButton, { onClick: function () { props.onNavigate('home'); } }),
          h('h2', { className: 'text-4xl font-bold text-white drop-shadow' }, '🎮 Mini Games'),
          h('div', { className: 'w-20' })
        ),
        h('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-6' },
          tiles.map(function (tile, index) {
            return h('button', {
              key: tile.id,
              onClick: function () {
                speak("Let's play " + tile.title + '!');
                props.onNavigate(tile.id);
              },
              className: 'game-card bg-white rounded-3xl shadow-xl p-8 cursor-pointer bounce-in w-full',
              style: { animationDelay: index * 0.05 + 's' }
            },
              h('div', { className: 'bg-gradient-to-br ' + tile.color + ' rounded-2xl p-8 mb-4' },
                h('div', { className: 'text-7xl text-center' }, tile.icon)
              ),
              h('h3', { className: 'text-2xl font-bold text-center text-gray-800' }, tile.title)
            );
          })
        )
      )
    );
  }

  /* ================================================================== *
   * Screen: Story Time
   * ================================================================== */

  var CLASSIC_STORIES = [
    {
      id: 1,
      title: 'The Three Little Pigs',
      emoji: '🐷',
      pages: [
        { text: 'Once upon a time, there were three little pigs who went out to build their own houses.', illustration: '🏠🐷🐷🐷' },
        { text: 'The first little pig built his house out of straw. It was quick and easy!', illustration: '🌾🏚️🐷' },
        { text: 'The second little pig built his house out of sticks. It took a little longer, but it was done soon.', illustration: '🪵🏚️🐷' },
        { text: 'The third little pig worked hard and built his house out of bricks. It took a long time, but it was very strong.', illustration: '🧱🏠🐷' },
        { text: 'One day, a big bad wolf came along. He saw the first pig\'s house of straw and said, "Little pig, little pig, let me come in!"', illustration: '🐺🌾🏚️' },
        { text: 'The pig said, "Not by the hair on my chinny chin chin!" So the wolf huffed and puffed and blew the house down!', illustration: '💨🌪️🐺' },
        { text: "The first pig ran to his brother's stick house. But the wolf followed and huffed and puffed and blew that house down too!", illustration: '💨🐺🏚️🐷🐷' },
        { text: "Both pigs ran to the brick house. The wolf huffed and puffed, but he couldn't blow it down!", illustration: '🏠🧱🐷🐷🐷' },
        { text: 'The wolf tried to climb down the chimney, but the smart pigs had a pot of boiling water waiting!', illustration: '🔥🍲🐺💦' },
        { text: 'The wolf ran away and never came back. The three pigs lived happily ever after in the strong brick house!', illustration: '🏠🐷🐷🐷🌈' }
      ]
    },
    {
      id: 2,
      title: 'Goldilocks and the Three Bears',
      emoji: '🐻',
      pages: [
        { text: 'Once upon a time, there was a little girl named Goldilocks. She went for a walk in the forest.', illustration: '👧🌲🌳🌲' },
        { text: 'She came upon a house and knocked on the door. When no one answered, she walked right in!', illustration: '🏠🚪👧' },
        { text: 'On the table were three bowls of porridge. She tasted the first bowl. "This porridge is too hot!"', illustration: '🥣🔥🥣🥣👧' },
        { text: 'She tasted the second bowl. "This porridge is too cold!" she said.', illustration: '🥣❄️👧' },
        { text: 'She tasted the third bowl. "This porridge is just right!" And she ate it all up!', illustration: '🥣✨👧😋' },
        { text: 'Goldilocks was tired, so she went upstairs. She tried the first chair. "This chair is too big!"', illustration: '🪑👧😰' },
        { text: 'She tried the second chair. "This chair is too big too!" Then she tried the third chair. "This is just right!" But then it broke!', illustration: '💥🪑👧' },
        { text: 'She found three beds upstairs. The first was too hard, the second too soft, but the third was just right. She fell asleep!', illustration: '🛏️👧💤' },
        { text: 'The three bears came home. "Someone\'s been eating my porridge!" said Papa Bear. "Someone\'s been eating mine too!" said Mama Bear. "Someone ate all of mine!" cried Baby Bear.', illustration: '🐻🐻🐻😱🥣' },
        { text: "They found Goldilocks sleeping in Baby Bear's bed. She woke up, saw the three bears, and ran out of the house as fast as she could! She never returned to the forest again.", illustration: '🐻🐻🐻👧💨' }
      ]
    },
    {
      id: 3,
      title: 'The Tortoise and the Hare',
      emoji: '🐢',
      pages: [
        { text: 'Once there was a speedy hare who bragged about how fast he could run.', illustration: '🐰💨✨' },
        { text: 'A slow tortoise heard the hare bragging and challenged him to a race!', illustration: '🐢🐰🏁' },
        { text: 'The hare laughed. "You want to race me? You\'re so slow!" But the tortoise was determined.', illustration: '🐰😂🐢💪' },
        { text: 'All the animals gathered to watch the big race. "Ready, set, go!" they shouted.', illustration: '🦊🐿️🦌🏁🐰🐢' },
        { text: 'The hare zoomed ahead, leaving the tortoise far behind. He was so far ahead that he decided to take a nap.', illustration: '🐰💤🌳🐢' },
        { text: 'While the hare slept, the tortoise kept going. Step by step, slowly but surely.', illustration: '🐢👣👣👣' },
        { text: 'The tortoise passed the sleeping hare! He kept going, never stopping.', illustration: '🐢🚶🐰💤' },
        { text: 'The hare woke up and looked around. "Where\'s the tortoise?" He looked ahead and couldn\'t believe his eyes!', illustration: '🐰😱🐢🏁' },
        { text: 'The tortoise was almost at the finish line! The hare ran as fast as he could, but it was too late.', illustration: '🐰💨💨🐢🏁' },
        { text: 'The tortoise crossed the finish line first! All the animals cheered. "Slow and steady wins the race!" they said.', illustration: '🏆🐢🎉🎊' }
      ]
    },
    {
      id: 4,
      title: 'Little Red Riding Hood',
      emoji: '👧',
      pages: [
        { text: 'Once upon a time, there was a sweet girl who always wore a red hooded cape. Everyone called her Little Red Riding Hood.', illustration: '👧🧥🔴🌹' },
        { text: 'One day, her mother asked her to take a basket of treats to her sick grandmother who lived in the woods.', illustration: '👩🧺👧🌲' },
        { text: '"Stay on the path and don\'t talk to strangers," her mother warned.', illustration: '👩⚠️👧🛤️' },
        { text: 'While walking through the woods, she met a big bad wolf. "Where are you going?" asked the wolf.', illustration: '👧🐺🌲🌳' },
        { text: '"I\'m taking treats to my grandmother\'s house," said Little Red Riding Hood, forgetting her mother\'s warning.', illustration: '👧💬🐺🧺' },
        { text: "The wolf had an idea. He ran ahead to grandmother's house and knocked on the door.", illustration: '🐺💨🏠🚪' },
        { text: 'The wolf tricked grandmother and locked her in the closet! Then he put on her nightgown and cap and got into her bed.', illustration: '🐺👵🛏️🚪' },
        { text: 'When Little Red Riding Hood arrived, she noticed something strange. "Grandmother, what big ears you have!"', illustration: '👧🐺🛏️👂' },
        { text: '"All the better to hear you with, my dear," said the wolf. "What big eyes you have!" "All the better to see you with!"', illustration: '👧🐺👀👂' },
        { text: 'A woodsman heard the commotion and burst in just in time! He chased the wolf away and freed grandmother. They all lived happily ever after!', illustration: '🪓👨👵👧🐺💨' }
      ]
    }
  ];

  function StoryTime(props) {
    var viewState = useState('menu');
    var storyState = useState(null);
    var pageState = useState(0);
    var draftState = useState({ title: '', content: '' });
    var recordingState = useState(false);

    var view = viewState[0], setView = viewState[1];
    var story = storyState[0], setStory = storyState[1];
    var page = pageState[0], setPage = pageState[1];
    var draft = draftState[0], setDraft = draftState[1];
    var recording = recordingState[0], setRecording = recordingState[1];

    var speak = props.speak;
    var recognitionRef = useRef(null);
    var timers = useTimers();

    useEffect(function () {
      if (view === 'menu') speak('Choose a story to read, or create your own!');
    }, [view, speak]);

    // Dictation must not outlive the screen. Timers are handled by useTimers.
    useEffect(function () {
      return function () {
        if (recognitionRef.current) {
          try { recognitionRef.current.stop(); } catch (err) { /* already stopped */ }
          recognitionRef.current = null;
        }
      };
    }, []);

    /**
     * Stops the read-aloud without leaving the page. A child who wants quiet —
     * or a parent in a waiting room — previously had to back out of the story
     * entirely, because the only way to cancel speech was to change screens.
     */
    function stopReading() {
      timers.clear();
      if (speechSupported()) {
        try { window.speechSynthesis.cancel(); } catch (err) { /* nothing to cancel */ }
      }
    }

    function openStory(entry) {
      setStory(entry);
      setPage(0);
      setView('read');
      speak(entry.title);
      timers.after(function () { speak(entry.pages[0].text); }, 1400);
    }

    function goToPage(nextPage) {
      if (!story) return;
      if (nextPage >= story.pages.length) {
        speak('The end! Would you like to read another story?');
        return;
      }
      if (nextPage < 0) return;
      setPage(nextPage);
      speak(story.pages[nextPage].text);
    }

    function startDictation() {
      var Recognition = SpeechRecognitionCtor();
      if (!Recognition) {
        // Typing always works offline, so this is a soft downgrade, not a wall.
        speak('Voice typing is not available on this device. You can type your story instead!');
        return;
      }

      var recognition = new Recognition();
      recognitionRef.current = recognition;
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onstart = function () {
        setRecording(true);
        speak("I'm listening! Tell me your story!");
      };
      recognition.onresult = function (event) {
        var addition = '';
        for (var i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) addition += event.results[i][0].transcript + ' ';
        }
        if (!addition) return;
        setDraft(function (current) {
          return { title: current.title, content: current.content + addition };
        });
      };
      recognition.onerror = function () { setRecording(false); };
      recognition.onend = function () {
        setRecording(false);
        recognitionRef.current = null;
      };

      try {
        recognition.start();
      } catch (err) {
        setRecording(false);
        speak('Voice typing could not start. You can type your story instead!');
        return;
      }

      timers.after(function () {
        if (recognitionRef.current) {
          try { recognitionRef.current.stop(); } catch (stopErr) { /* already stopped */ }
        }
      }, 30000);
    }

    function saveStory() {
      if (!draft.title.trim() || !draft.content.trim()) {
        speak('Please add a title and some words to your story!');
        return;
      }
      var stories = readJSON(KEYS.stories, []);
      if (!Array.isArray(stories)) stories = [];
      stories.push({
        id: Date.now(),
        title: draft.title.trim(),
        content: draft.content.trim(),
        timestamp: new Date().toISOString()
      });
      if (!writeJSON(KEYS.stories, stories.slice(-100))) {
        speak('This device is out of space to save stories.');
        return;
      }
      logActivity('story', 'Wrote a story: ' + draft.title.trim());
      awardSticker('author', speak);
      speak('Your story has been saved! Great job!');
      setDraft({ title: '', content: '' });
      setView('menu');
    }

    if (view === 'read' && story) {
      var current = story.pages[page];
      return h('div', {
        className: 'min-h-screen bg-gradient-to-br from-blue-400 via-purple-400 to-pink-500 p-6'
      },
        h('div', { className: 'max-w-4xl mx-auto' },
          h('div', { className: 'flex items-center justify-between mb-6 gap-3' },
            h(BackButton, {
              onClick: function () {
                setView('menu');
                speak('Going back to the story menu!');
              }
            }),
            h('h2', { className: 'text-2xl font-bold text-white drop-shadow text-center' }, story.title),
            h(Badge, null, page + 1, '/', story.pages.length)
          ),
          h('div', { className: 'bg-white rounded-3xl shadow-2xl p-8 mb-6 min-h-[500px]' },
            h('div', {
              className: 'bg-gradient-to-br from-yellow-100 via-pink-100 to-purple-100 rounded-2xl p-8 mb-6 text-center min-h-[200px] flex items-center justify-center'
            },
              h('div', { className: 'text-8xl leading-relaxed' }, current.illustration)
            ),
            h('div', { className: 'text-center' },
              h('p', { className: 'text-2xl text-gray-800 leading-relaxed font-medium' }, current.text)
            )
          ),
          h('div', { className: 'flex gap-4 flex-wrap' },
            h('button', {
              onClick: function () { goToPage(page - 1); },
              disabled: page === 0,
              className: 'flex-1 bg-blue-500 hover:bg-blue-600 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-bold py-4 px-6 rounded-2xl shadow-lg transform hover:scale-105 transition-all'
            }, '← Previous'),
            h('button', {
              onClick: function () { speak(current.text); },
              className: 'bg-purple-500 hover:bg-purple-600 text-white font-bold py-4 px-8 rounded-2xl shadow-lg transform hover:scale-105 transition-all'
            }, '🔊 Read Aloud'),
            h('button', {
              onClick: stopReading,
              'aria-label': 'Stop reading aloud',
              className: 'bg-gray-500 hover:bg-gray-600 text-white font-bold py-4 px-6 rounded-2xl shadow-lg transform hover:scale-105 transition-all'
            }, '⏹️ Quiet'),
            h('button', {
              onClick: function () { goToPage(page + 1); },
              disabled: page === story.pages.length - 1,
              className: 'flex-1 bg-green-500 hover:bg-green-600 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-bold py-4 px-6 rounded-2xl shadow-lg transform hover:scale-105 transition-all'
            }, 'Next →')
          )
        )
      );
    }

    if (view === 'create') {
      return h('div', {
        className: 'min-h-screen bg-gradient-to-br from-orange-400 via-red-400 to-pink-500 p-6'
      },
        h('div', { className: 'max-w-4xl mx-auto' },
          h('div', { className: 'flex items-center justify-between mb-6 gap-3' },
            h(BackButton, {
              onClick: function () {
                setView('menu');
                speak('Going back to the story menu!');
              }
            }),
            h('h2', { className: 'text-3xl font-bold text-white drop-shadow' }, '✍️ Create Your Story'),
            h('div', { className: 'w-20' })
          ),
          h('div', { className: 'bg-white rounded-3xl shadow-2xl p-8 mb-6' },
            h('label', {
              htmlFor: 'story-title',
              className: 'block text-xl font-bold text-gray-700 mb-3'
            }, 'Story Title:'),
            h('input', {
              id: 'story-title',
              type: 'text',
              value: draft.title,
              maxLength: 80,
              onChange: function (event) {
                var value = event.target.value;
                setDraft(function (cur) { return { title: value, content: cur.content }; });
              },
              className: 'w-full px-4 py-3 text-lg border-4 border-purple-300 rounded-2xl focus:outline-none focus:border-purple-500 mb-6',
              placeholder: 'My Amazing Story'
            }),
            h('label', {
              htmlFor: 'story-body',
              className: 'block text-xl font-bold text-gray-700 mb-3'
            }, 'Your Story:'),
            h('textarea', {
              id: 'story-body',
              value: draft.content,
              maxLength: 5000,
              onChange: function (event) {
                var value = event.target.value;
                setDraft(function (cur) { return { title: cur.title, content: value }; });
              },
              className: 'w-full px-4 py-3 text-lg border-4 border-purple-300 rounded-2xl focus:outline-none focus:border-purple-500 min-h-64',
              placeholder: 'Once upon a time...'
            })
          ),
          h('div', { className: 'grid grid-cols-1 md:grid-cols-3 gap-4' },
            h('button', {
              onClick: startDictation,
              disabled: recording,
              className: classNames(
                'bg-red-500 hover:bg-red-600 text-white font-bold py-4 px-6 rounded-2xl shadow-lg transform hover:scale-105 transition-all disabled:opacity-50',
                recording ? 'listening-pulse' : ''
              )
            }, recording ? '⏺️ Recording...' : '🎤 Record Story'),
            h('button', {
              onClick: function () {
                setDraft({ title: '', content: '' });
                speak('Story cleared!');
              },
              className: 'bg-gray-500 hover:bg-gray-600 text-white font-bold py-4 px-6 rounded-2xl shadow-lg transform hover:scale-105 transition-all'
            }, '🗑️ Clear'),
            h('button', {
              onClick: saveStory,
              className: 'bg-green-500 hover:bg-green-600 text-white font-bold py-4 px-6 rounded-2xl shadow-lg transform hover:scale-105 transition-all'
            }, '💾 Save Story')
          )
        )
      );
    }

    return h('div', {
      className: 'min-h-screen bg-gradient-to-br from-blue-400 via-purple-400 to-pink-500 p-6'
    },
      h('div', { className: 'max-w-4xl mx-auto' },
        h('div', { className: 'flex items-center justify-between mb-8 gap-3' },
          h(BackButton, { onClick: function () { props.onNavigate('home'); } }),
          h('h2', { className: 'text-4xl font-bold text-white drop-shadow' }, '📚 Story Time'),
          h('div', { className: 'w-20' })
        ),
        h('div', { className: 'mb-8' },
          h('button', {
            onClick: function () {
              setView('create');
              speak("Let's create your own story! You can type or use your voice!");
            },
            className: 'w-full bg-gradient-to-r from-orange-400 to-pink-500 text-white font-bold py-6 px-8 rounded-3xl text-2xl shadow-2xl transform hover:scale-105 transition-all'
          }, '✍️ Create Your Own Story')
        ),
        h('h3', { className: 'text-2xl font-bold text-white mb-4 text-center drop-shadow' }, 'Classic Stories'),
        h('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-6' },
          CLASSIC_STORIES.map(function (entry, index) {
            return h('button', {
              key: entry.id,
              onClick: function () { openStory(entry); },
              className: 'game-card bg-white rounded-3xl shadow-xl p-8 cursor-pointer bounce-in w-full',
              style: { animationDelay: index * 0.1 + 's' }
            },
              h('div', { className: 'bg-gradient-to-br from-purple-400 to-pink-500 rounded-2xl p-8 mb-4' },
                h('div', { className: 'text-7xl text-center' }, entry.emoji)
              ),
              h('h3', { className: 'text-xl font-bold text-center text-gray-800' }, entry.title),
              h('p', { className: 'text-center text-gray-600 text-sm mt-2' }, entry.pages.length, ' pages')
            );
          })
        )
      )
    );
  }

  /* ================================================================== *
   * Time limits
   * ================================================================== */

  /**
   * Counts only foreground time. A tab left open in the background used to keep
   * accruing "minutes played", which made the parent numbers meaningless and
   * could burn through a daily limit while nobody was at the device.
   */
  function useMinutesToday() {
    var minutesState = useState(function () {
      var usage = readJSON(KEYS.usage, {});
      return (usage && usage[todayKey()]) || 0;
    });
    var minutes = minutesState[0];
    var setMinutes = minutesState[1];
    var carrySeconds = useRef(0);

    useEffect(function () {
      var TICK_SECONDS = 10;

      /** Writes whole minutes out of the carry; `force` rounds up a part-minute. */
      function commit(force) {
        var whole = Math.floor(carrySeconds.current / 60);
        if (force && whole === 0 && carrySeconds.current >= 30) whole = 1;
        if (whole === 0) return;
        carrySeconds.current -= Math.min(carrySeconds.current, whole * 60);

        var usage = readJSON(KEYS.usage, {});
        if (!usage || typeof usage !== 'object') usage = {};
        var key = todayKey();
        usage[key] = (usage[key] || 0) + whole;

        // Retention limit: keep roughly two months of history, no more.
        var cutoff = Date.now() - 60 * 24 * 60 * 60 * 1000;
        Object.keys(usage).forEach(function (day) {
          var when = new Date(day).getTime();
          if (!isNaN(when) && when < cutoff) delete usage[day];
        });

        writeJSON(KEYS.usage, usage);
        setMinutes(usage[key]);
      }

      var id = setInterval(function () {
        if (document.visibilityState !== 'visible') return;
        carrySeconds.current += TICK_SECONDS;
        commit(false);
      }, TICK_SECONDS * 1000);

      // Closing the tab or switching away mid-minute used to throw that
      // part-minute away, so a child who played in short bursts registered far
      // fewer minutes than they had — and a daily limit never caught up.
      function onHide() {
        if (document.visibilityState === 'hidden') commit(true);
      }
      document.addEventListener('visibilitychange', onHide);

      return function () {
        clearInterval(id);
        document.removeEventListener('visibilitychange', onHide);
        commit(true);
      };
    }, []);

    return [minutes, setMinutes];
  }

  function WindDownBanner(props) {
    return h('div', {
      role: 'status',
      className: 'bg-amber-200 text-amber-800 text-center font-bold py-2 px-4'
    }, '⏳ ', props.minutesLeft, ' more ',
      props.minutesLeft === 1 ? 'minute' : 'minutes', ' of play time today');
  }

  /** Shown when the daily limit is used up. Calm, and never a dead end. */
  function TimeUpScreen(props) {
    var askingState = useState(false);
    var asking = askingState[0], setAsking = askingState[1];
    var speak = props.speak;

    useEffect(function () {
      speak("That's all the play time for today. Great work! See you next time.");
    }, [speak]);

    if (asking) {
      return h(ParentGate, {
        title: 'Add more time?',
        description: 'Enter the parent PIN to add 15 more minutes today.',
        confirmLabel: 'Add 15 minutes',
        onCancel: function () { setAsking(false); },
        onUnlocked: function () {
          setAsking(false);
          props.onGrantTime();
        }
      });
    }

    return h('div', {
      className: 'min-h-screen flex items-center justify-center p-6 bg-gradient-to-br from-indigo-400 via-purple-400 to-pink-400'
    },
      h('div', { className: 'bg-white rounded-3xl shadow-2xl p-8 max-w-md w-full text-center' },
        h('div', { className: 'text-7xl mb-4' }, '🌙'),
        h('h1', { className: 'text-3xl font-bold text-purple-600 mb-2' }, 'All done for today!'),
        h('p', { className: 'text-gray-600 text-lg mb-6' },
          'Great playing, ', props.userName,
          '. Your drawings and stories are all saved for next time.'),
        h('div', { className: 'bg-purple-50 rounded-2xl p-4 mb-6' },
          h('p', { className: 'text-gray-700 font-bold' }, props.minutesToday, ' minutes of learning today'),
          h('p', { className: 'text-gray-600 text-sm mt-2' },
            earnedStickers().length, ' stickers collected so far')
        ),
        h('button', {
          onClick: function () { setAsking(true); },
          className: 'bg-purple-600 text-white font-bold py-3 px-6 rounded-full shadow-lg'
        }, 'Ask a grown-up')
      )
    );
  }

  /* ================================================================== *
   * Parent area
   * ================================================================== */

  // Wrong-PIN attempts allowed before a pause. Four digits is 10,000
  // combinations, which an unsupervised child with a spare afternoon can walk
  // through; a few seconds of cooldown makes that stop being worth doing,
  // without ever locking a parent out of their own dashboard.
  var PIN_ATTEMPT_LIMIT = 5;
  var PIN_COOLDOWN_SECONDS = 30;

  /** PIN entry. Sets the PIN on first use, checks it after that. */
  function ParentGate(props) {
    var pinState = useState('');
    var errorState = useState('');
    var attemptsState = useState(0);
    var cooldownState = useState(0);

    var pin = pinState[0], setPin = pinState[1];
    var error = errorState[0], setError = errorState[1];
    var attempts = attemptsState[0], setAttempts = attemptsState[1];
    var cooldown = cooldownState[0], setCooldown = cooldownState[1];

    var storedPin = readJSON(KEYS.pin, null);
    var surfaceRef = useModalChrome(props.onCancel);

    // Counts the cooldown down a second at a time so the parent can see it end.
    useEffect(function () {
      if (cooldown <= 0) return undefined;
      var id = setTimeout(function () { setCooldown(cooldown - 1); }, 1000);
      return function () { clearTimeout(id); };
    }, [cooldown]);

    function submit() {
      if (cooldown > 0) return;
      if (!/^\d{4}$/.test(pin)) {
        setError('Please enter 4 digits.');
        return;
      }
      if (!storedPin) {
        writeJSON(KEYS.pin, pin);
        props.onUnlocked();
        return;
      }
      if (pin === storedPin) {
        props.onUnlocked();
        return;
      }

      var used = attempts + 1;
      setAttempts(used);
      setPin('');
      if (used >= PIN_ATTEMPT_LIMIT) {
        setAttempts(0);
        setCooldown(PIN_COOLDOWN_SECONDS);
        setError('Too many tries. Wait a moment and try again.');
        return;
      }
      setError('That PIN did not match. Try again.');
    }

    return h('div', {
      className: 'fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center p-4 z-50'
    },
      h('div', {
        ref: surfaceRef,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': props.title || 'Parent Area',
        className: 'bg-white rounded-3xl shadow-2xl p-8 max-w-sm w-full text-center'
      },
        h('div', { className: 'text-5xl mb-3' }, '🔒'),
        h('h2', { className: 'text-2xl font-bold text-gray-800 mb-1' }, props.title || 'Parent Area'),
        h('p', { className: 'text-gray-500 mb-5 text-sm' },
          props.description || (storedPin
            ? 'Enter your 4-digit PIN.'
            : 'Create a 4-digit PIN. You will need it each time.')),
        h('input', {
          type: 'password',
          inputMode: 'numeric',
          maxLength: 4,
          value: pin,
          autoFocus: true,
          disabled: cooldown > 0,
          onChange: function (event) {
            setPin(event.target.value.replace(/\D/g, ''));
            setError('');
          },
          onKeyDown: function (event) { if (event.key === 'Enter') submit(); },
          'aria-label': 'Parent PIN',
          className: 'w-40 text-center text-3xl tracking-[0.5em] border-4 border-gray-200 rounded-2xl py-3 mb-3 focus:border-purple-400 outline-none disabled:opacity-50'
        }),
        error ? h('p', { role: 'alert', className: 'text-red-500 text-sm mb-3' }, error) : null,
        cooldown > 0
          ? h('p', { role: 'status', className: 'text-gray-500 text-sm mb-3' },
            'Try again in ', cooldown, ' second', cooldown === 1 ? '' : 's', '.')
          : null,
        h('div', { className: 'flex gap-3 justify-center' },
          h('button', {
            onClick: props.onCancel,
            className: 'bg-gray-200 text-gray-700 font-bold py-3 px-5 rounded-full'
          }, 'Cancel'),
          h('button', {
            onClick: submit,
            disabled: cooldown > 0,
            className: 'bg-purple-600 text-white font-bold py-3 px-6 rounded-full shadow-lg disabled:opacity-50 disabled:cursor-not-allowed'
          }, props.confirmLabel || (storedPin ? 'Unlock' : 'Set PIN'))
        )
      )
    );
  }

  /* ------------------------------------------------------------------ *
   * Install to home screen
   * ------------------------------------------------------------------ */

  /** True when the app is already running in its own window, not a browser tab. */
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }

  function isIOS() {
    var ua = window.navigator.userAgent;
    // iPadOS reports as Macintosh, so touch support disambiguates it.
    return /iPad|iPhone|iPod/.test(ua) ||
      (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }

  /**
   * Offers a real install. Chrome and Edge hand us a deferred prompt we can
   * fire on a click; iOS has no such API, so it gets the exact menu steps
   * instead of a button that would do nothing.
   */
  function InstallPanel() {
    var availableState = useState(function () { return !!window.__installPrompt; });
    var installedState = useState(isStandalone);
    var busyState = useState(false);

    var available = availableState[0], setAvailable = availableState[1];
    var installed = installedState[0], setInstalled = installedState[1];
    var busy = busyState[0], setBusy = busyState[1];

    useEffect(function () {
      function onAvailable() { setAvailable(true); }
      function onCompleted() {
        setAvailable(false);
        setInstalled(true);
      }
      window.addEventListener('cp-install-available', onAvailable);
      window.addEventListener('cp-install-completed', onCompleted);
      return function () {
        window.removeEventListener('cp-install-available', onAvailable);
        window.removeEventListener('cp-install-completed', onCompleted);
      };
    }, []);

    function install() {
      var deferred = window.__installPrompt;
      if (!deferred) return;
      setBusy(true);
      deferred.prompt();
      deferred.userChoice.then(function (choice) {
        setBusy(false);
        if (choice && choice.outcome === 'accepted') {
          window.__installPrompt = null;
          setAvailable(false);
          setInstalled(true);
        }
      }).catch(function () {
        setBusy(false);
      });
    }

    if (installed) {
      return h('div', { className: 'bg-green-50 rounded-2xl p-4' },
        h('h3', { className: 'font-bold text-green-800 mb-2' }, '📲 Installed'),
        h('p', { className: 'text-sm text-gray-700' },
          'Creative Playground is running as an installed app on this device. It opens in its ' +
          'own window and works with no connection.')
      );
    }

    return h('div', { className: 'bg-blue-50 rounded-2xl p-4' },
      h('h3', { className: 'font-bold text-blue-700 mb-2' }, '📲 Install on this device'),
      h('p', { className: 'text-sm text-gray-700 mb-3' },
        'Installing gives the app its own icon and opens it in a full window with no browser ' +
        'bar — and it keeps working with no connection.'),
      available
        ? h('button', {
          onClick: install,
          disabled: busy,
          className: 'bg-blue-500 hover:bg-blue-600 text-white font-bold py-3 px-6 rounded-full shadow disabled:opacity-50'
        }, busy ? 'Installing…' : 'Install app')
        : h('div', { className: 'text-sm text-gray-700' },
          isIOS()
            ? h('div', null,
              h('p', { className: 'mb-2' }, 'On iPhone and iPad, install it from Safari:'),
              h('ul', { className: 'list-disc pl-5 space-y-1' },
                h('li', null, 'Tap the Share button at the bottom of Safari.'),
                h('li', null, 'Choose "Add to Home Screen".'),
                h('li', null, 'Tap Add. It then opens in its own window, like any other app.')
              ))
            : h('p', null,
              'Your browser has not offered an install yet. Make sure the page is served over ' +
              'https, then look for the install icon in the address bar or "Install app" in the ' +
              'browser menu.'))
    );
  }

  /* ------------------------------------------------------------------ *
   * Parent dashboard helpers
   * ------------------------------------------------------------------ */

  var DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  /**
   * The last seven days including today, oldest first. Built from dates rather
   * than from the stored keys so a day with no play still shows as an empty
   * column — the gaps are the part a parent is reading for.
   */
  function lastSevenDays(usage) {
    var out = [];
    for (var back = 6; back >= 0; back--) {
      var day = new Date();
      day.setHours(12, 0, 0, 0);
      day.setDate(day.getDate() - back);
      var key = day.toDateString();
      out.push({
        key: key,
        label: DAY_LABELS[day.getDay()],
        isToday: back === 0,
        minutes: (usage && usage[key]) || 0
      });
    }
    return out;
  }

  /**
   * Rounds played per game, from the activity log. Every game logs a detail
   * line that starts with its own title, so matching on that prefix needs no
   * extra field and keeps working for logs written by older versions.
   */
  function roundsPerGame(log) {
    var counts = {};
    log.forEach(function (entry) {
      if (entry.type !== 'game' || !entry.detail) return;
      for (var i = 0; i < GAMES.length; i++) {
        if (entry.detail.indexOf(GAMES[i].title) === 0) {
          counts[GAMES[i].id] = (counts[GAMES[i].id] || 0) + 1;
          return;
        }
      }
    });

    return GAMES.map(function (game) {
      return { id: game.id, icon: game.icon, title: game.title, count: counts[game.id] || 0 };
    }).sort(function (a, b) { return b.count - a.count; });
  }

  /**
   * Hands the browser a file to save. Used for a single drawing and for the
   * whole-data export; both are generated on the device and never uploaded.
   */
  function downloadData(filename, href, revoke) {
    try {
      var link = document.createElement('a');
      link.href = href;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (revoke) setTimeout(function () { URL.revokeObjectURL(href); }, 4000);
      return true;
    } catch (err) {
      return false;
    }
  }

  /** A simple bar chart of the week. SVG so it needs no charting library. */
  function WeekChart(props) {
    var days = props.days;
    var peak = days.reduce(function (most, day) {
      return Math.max(most, day.minutes);
    }, 0);

    if (peak === 0) {
      return h('p', { className: 'text-sm text-gray-500' },
        'No play recorded in the last seven days.');
    }

    return h('div', { className: 'flex items-end justify-between gap-2 h-32' },
      days.map(function (day) {
        var share = Math.max(4, Math.round((day.minutes / peak) * 100));
        return h('div', {
          key: day.key,
          className: 'flex-1 flex flex-col items-center justify-end h-full gap-1'
        },
          h('span', { className: 'text-xs font-bold text-gray-600' },
            day.minutes > 0 ? String(day.minutes) : ''),
          h('div', {
            role: 'img',
            'aria-label': day.label + ': ' + day.minutes + ' minutes',
            className: classNames(
              'w-full rounded-t-lg',
              day.isToday ? 'bg-indigo-600' : 'bg-indigo-300'
            ),
            style: { height: share + '%' }
          }),
          h('span', { className: 'text-xs text-gray-500' }, day.label)
        );
      })
    );
  }

  function ToggleRow(props) {
    return h('div', { className: 'flex items-center justify-between bg-gray-50 rounded-2xl p-4 gap-4' },
      h('div', null,
        h('p', { className: 'font-bold text-gray-800' }, props.label),
        h('p', { className: 'text-sm text-gray-600' }, props.description)
      ),
      h('button', {
        onClick: function () { props.onChange(!props.checked); },
        role: 'switch',
        'aria-checked': props.checked,
        'aria-label': props.label,
        className: classNames(
          'font-bold py-2 px-6 rounded-full text-sm',
          props.checked ? 'bg-green-500 text-white' : 'bg-gray-300 text-gray-700'
        )
      }, props.checked ? 'On' : 'Off')
    );
  }

  function ParentDashboard(props) {
    var tabState = useState('summary');
    var drawingsState = useState([]);
    var storiesState = useState([]);
    var logState = useState([]);
    var usageState = useState(function () { return readJSON(KEYS.usage, {}) || {}; });

    var tab = tabState[0], setTab = tabState[1];
    var drawings = drawingsState[0], setDrawings = drawingsState[1];
    var stories = storiesState[0], setStories = storiesState[1];
    var log = logState[0], setLog = logState[1];
    var usage = usageState[0], setUsage = usageState[1];

    var settings = props.settings;
    var updateSettings = props.updateSettings;
    var surfaceRef = useModalChrome(props.onClose);

    useEffect(function () {
      var savedDrawings = readJSON(KEYS.drawings, []);
      var savedStories = readJSON(KEYS.stories, []);
      var savedLog = readJSON(KEYS.log, []);
      setDrawings(Array.isArray(savedDrawings) ? savedDrawings : []);
      setStories(Array.isArray(savedStories) ? savedStories : []);
      setLog(Array.isArray(savedLog) ? savedLog.slice().reverse() : []);
      setUsage(readJSON(KEYS.usage, {}) || {});
    }, []);

    var days = useMemo(function () { return lastSevenDays(usage); }, [usage]);
    var minutesToday = usage[todayKey()] || 0;
    var minutesThisWeek = useMemo(function () {
      return days.reduce(function (total, day) { return total + day.minutes; }, 0);
    }, [days]);
    var perGame = useMemo(function () { return roundsPerGame(log); }, [log]);

    function countByType(type) {
      return log.filter(function (entry) { return entry.type === type; }).length;
    }

    /** Removes one drawing or one story, rather than all or nothing. */
    function removeDrawing(id) {
      if (!window.confirm('Delete this drawing? This cannot be undone.')) return;
      var kept = drawings.filter(function (entry) { return entry.id !== id; });
      writeJSON(KEYS.drawings, kept);
      setDrawings(kept);
    }

    function removeStory(id) {
      if (!window.confirm('Delete this story? This cannot be undone.')) return;
      var kept = stories.filter(function (entry) { return entry.id !== id; });
      writeJSON(KEYS.stories, kept);
      setStories(kept);
    }

    function saveDrawingToDevice(entry) {
      var stamp = new Date(entry.timestamp).toISOString().slice(0, 10);
      // The stored value is already a data: URL, so this needs no blob at all.
      downloadData('drawing-' + stamp + '-' + entry.id + '.png', entry.data, false);
    }

    /**
     * Everything the app holds, as one JSON file. A parent moving to a new
     * device or keeping a copy of their child's work should not have to trust
     * that the browser's storage survives — and since there is no server, this
     * is the only way to get the work off the device.
     */
    function exportEverything() {
      var payload = {
        exportedAt: new Date().toISOString(),
        app: 'Creative Playground',
        formatVersion: 1,
        childName: readJSON(KEYS.name, '') || '',
        drawings: drawings,
        stories: stories,
        stickers: earnedStickers(),
        usageMinutesByDay: usage,
        activityLog: readJSON(KEYS.log, []),
        settings: settings
      };

      try {
        var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var stamp = new Date().toISOString().slice(0, 10);
        if (!downloadData('creative-playground-' + stamp + '.json', url, true)) {
          URL.revokeObjectURL(url);
          window.alert('This browser would not start the download.');
        }
      } catch (err) {
        window.alert('This browser could not build the export file.');
      }
    }

    function deleteEverything() {
      var confirmed = window.confirm(
        'Delete ALL saved drawings, stories, stickers and activity history? This cannot be undone.'
      );
      if (!confirmed) return;
      [KEYS.drawings, KEYS.stories, KEYS.log, KEYS.stickers, KEYS.usage, KEYS.grants].forEach(function (key) {
        try { localStorage.removeItem(key); } catch (err) { /* nothing more we can do */ }
      });
      setDrawings([]);
      setStories([]);
      setLog([]);
      setUsage({});
      props.onDataCleared();
      window.alert('All child data has been deleted from this device.');
    }

    var TABS = [
      { id: 'summary', label: '📊 Summary' },
      { id: 'drawings', label: '🎨 Drawings' },
      { id: 'stories', label: '📖 Stories' },
      { id: 'log', label: '🕑 Activity' },
      { id: 'settings', label: '⚙️ Settings' },
      { id: 'privacy', label: '🔐 Privacy' }
    ];

    return h('div', {
      className: 'fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50'
    },
      h('div', {
        ref: surfaceRef,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': 'Parent Dashboard',
        className: 'bg-white rounded-3xl shadow-2xl p-6 max-w-4xl w-full max-h-[92vh] overflow-y-auto'
      },
        h('div', { className: 'flex items-center justify-between mb-4 gap-3' },
          h('h2', { className: 'text-2xl font-bold text-gray-800' }, '👨‍👩‍👧 Parent Dashboard'),
          h('button', {
            onClick: props.onClose,
            className: 'bg-gray-500 text-white font-bold py-2 px-4 rounded-full'
          }, 'Close')
        ),

        h('div', { className: 'flex gap-2 mb-5 flex-wrap' },
          TABS.map(function (entry) {
            return h('button', {
              key: entry.id,
              onClick: function () { setTab(entry.id); },
              'aria-current': tab === entry.id,
              className: classNames(
                'font-bold py-2 px-4 rounded-full text-sm',
                tab === entry.id ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-600'
              )
            }, entry.label);
          })
        ),

        tab === 'summary' ? h('div', null,
          h('div', { className: 'bg-purple-50 rounded-2xl p-4 mb-4' },
            h('p', { className: 'text-lg text-gray-700' },
              h('strong', null, 'Child:'), ' ', props.userName)
          ),
          h('div', { className: 'grid grid-cols-2 md:grid-cols-4 gap-3 mb-4' },
            h('div', { className: 'bg-blue-50 rounded-2xl p-4 text-center' },
              h('p', { className: 'text-3xl font-bold text-blue-700' }, minutesToday),
              h('p', { className: 'text-xs text-gray-600 mt-1' }, 'minutes today')
            ),
            h('div', { className: 'bg-indigo-50 rounded-2xl p-4 text-center' },
              h('p', { className: 'text-3xl font-bold text-indigo-700' }, minutesThisWeek),
              h('p', { className: 'text-xs text-gray-600 mt-1' }, 'minutes this week')
            ),
            h('div', { className: 'bg-green-50 rounded-2xl p-4 text-center' },
              h('p', { className: 'text-3xl font-bold text-green-700' }, countByType('game')),
              h('p', { className: 'text-xs text-gray-600 mt-1' }, 'game rounds')
            ),
            h('div', { className: 'bg-amber-50 rounded-2xl p-4 text-center' },
              h('p', { className: 'text-3xl font-bold text-amber-700' }, earnedStickers().length),
              h('p', { className: 'text-xs text-gray-600 mt-1' }, 'stickers earned')
            )
          ),
          h('div', { className: 'bg-white border-4 border-gray-100 rounded-2xl p-4 mb-4' },
            h('h3', { className: 'font-bold text-gray-800 mb-3' }, 'This week'),
            h(WeekChart, { days: days }),
            h('p', { className: 'text-xs text-gray-500 mt-3' },
              'Minutes per day. Only time with the app actually in front of the child is counted.')
          ),
          h('div', { className: 'bg-white border-4 border-gray-100 rounded-2xl p-4 mb-4' },
            h('h3', { className: 'font-bold text-gray-800 mb-1' }, 'What they are practising'),
            h('p', { className: 'text-xs text-gray-500 mb-3' },
              'Rounds played per game, most played first — the quiet rows are the skills worth steering toward.'),
            h('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-2' },
              perGame.map(function (game) {
                return h('div', {
                  key: game.id,
                  className: 'flex items-center justify-between bg-gray-50 rounded-xl px-3 py-2 gap-3'
                },
                  h('span', { className: 'text-gray-700 text-sm' }, game.icon, ' ', game.title),
                  h('span', {
                    className: classNames(
                      'font-bold text-sm',
                      game.count === 0 ? 'text-gray-400' : 'text-indigo-700'
                    )
                  }, game.count)
                );
              })
            )
          ),
          h('div', { className: 'bg-gray-50 rounded-2xl p-4' },
            h('p', { className: 'text-gray-700' },
              h('strong', null, drawings.length), ' drawings saved · ',
              h('strong', null, stories.length), ' stories written'),
            h('p', { className: 'text-sm text-gray-500 mt-2' },
              'There is no private chat and no diary in this app. Everything the child creates is listed in these tabs.')
          )
        ) : null,

        tab === 'drawings' ? h('div', null,
          h('h3', { className: 'text-lg font-bold text-gray-800 mb-3' },
            'Saved Drawings (', drawings.length, ')'),
          drawings.length === 0
            ? h('p', { className: 'text-gray-500' }, 'No drawings saved yet.')
            : h('div', { className: 'grid grid-cols-2 md:grid-cols-3 gap-4' },
              drawings.map(function (entry) {
                return h('div', { key: entry.id, className: 'bg-gray-100 rounded-2xl p-2' },
                  h('img', {
                    src: entry.data,
                    alt: "Child's drawing",
                    className: 'w-full rounded-xl'
                  }),
                  h('p', { className: 'text-xs text-gray-600 text-center mt-2' },
                    new Date(entry.timestamp).toLocaleString()),
                  h('div', { className: 'flex gap-2 mt-2' },
                    h('button', {
                      onClick: function () { saveDrawingToDevice(entry); },
                      className: 'flex-1 bg-white text-gray-700 font-bold text-xs py-2 rounded-xl shadow'
                    }, '⬇️ Save'),
                    h('button', {
                      onClick: function () { removeDrawing(entry.id); },
                      'aria-label': 'Delete this drawing',
                      className: 'flex-1 bg-white text-red-600 font-bold text-xs py-2 rounded-xl shadow'
                    }, '🗑️ Delete')
                  )
                );
              })
            )
        ) : null,

        tab === 'stories' ? h('div', null,
          h('h3', { className: 'text-lg font-bold text-gray-800 mb-3' },
            'Stories Written (', stories.length, ')'),
          stories.length === 0
            ? h('p', { className: 'text-gray-500' }, 'No stories written yet.')
            : h('div', { className: 'space-y-3' },
              stories.map(function (entry) {
                return h('div', { key: entry.id, className: 'bg-gray-50 rounded-2xl p-4' },
                  h('div', { className: 'flex items-start justify-between gap-3' },
                    h('div', null,
                      h('p', { className: 'font-bold text-gray-800' }, entry.title),
                      h('p', { className: 'text-xs text-gray-500 mb-2' },
                        new Date(entry.timestamp).toLocaleString())
                    ),
                    h('button', {
                      onClick: function () { removeStory(entry.id); },
                      'aria-label': 'Delete the story ' + entry.title,
                      className: 'bg-white text-red-600 font-bold text-xs py-2 px-3 rounded-xl shadow'
                    }, '🗑️')
                  ),
                  h('p', { className: 'text-gray-700 whitespace-pre-wrap text-sm' }, entry.content)
                );
              })
            )
        ) : null,

        tab === 'log' ? h('div', null,
          h('h3', { className: 'text-lg font-bold text-gray-800 mb-3' }, 'Recent Activity'),
          log.length === 0
            ? h('p', { className: 'text-gray-500' }, 'Nothing recorded yet.')
            : h('div', { className: 'space-y-2 max-h-96 overflow-y-auto' },
              log.slice(0, 100).map(function (entry, index) {
                return h('div', {
                  key: index,
                  className: 'flex justify-between bg-gray-50 rounded-xl px-4 py-2 text-sm gap-4'
                },
                  h('span', { className: 'text-gray-800' }, entry.detail || entry.type),
                  h('span', { className: 'text-gray-400' }, new Date(entry.timestamp).toLocaleString())
                );
              })
            )
        ) : null,

        tab === 'settings' ? h('div', { className: 'space-y-3' },
          h(InstallPanel, null),
          h('div', { className: 'bg-indigo-50 rounded-2xl p-4' },
            h('h3', { className: 'font-bold text-indigo-700 mb-2' }, 'Daily play time'),
            h('p', { className: 'text-sm text-gray-700 mb-3' },
              'A gentle warning appears in the last 5 minutes, then a calm end-of-day screen. You can always add more time with your PIN.'),
            h('div', { className: 'flex gap-2 flex-wrap' },
              [0, 15, 30, 45, 60].map(function (limit) {
                return h('button', {
                  key: limit,
                  onClick: function () { updateSettings({ dailyLimitMinutes: limit }); },
                  'aria-pressed': settings.dailyLimitMinutes === limit,
                  className: classNames(
                    'font-bold py-2 px-4 rounded-full text-sm',
                    settings.dailyLimitMinutes === limit
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white text-gray-700'
                  )
                }, limit === 0 ? 'No limit' : limit + ' min');
              })
            ),
            props.grantedMinutes > 0
              ? h('p', { className: 'text-sm text-gray-600 mt-2' },
                '+', props.grantedMinutes, ' extra minutes granted today')
              : null
          ),
          h(ToggleRow, {
            label: 'Spoken voice',
            description: 'Reads instructions and encouragement aloud.',
            checked: settings.voiceEnabled,
            onChange: function (value) { updateSettings({ voiceEnabled: value }); }
          }),
          h(ToggleRow, {
            label: 'Game sounds',
            description: 'Tones for taps, matches and rhythms.',
            checked: settings.soundEnabled,
            onChange: function (value) { updateSettings({ soundEnabled: value }); }
          }),
          h(ToggleRow, {
            label: 'Reduce motion',
            description: 'Turns off bouncing and pulsing animations.',
            checked: settings.reducedMotion,
            onChange: function (value) { updateSettings({ reducedMotion: value }); }
          }),
          h(ToggleRow, {
            label: 'Dyslexia-friendly text',
            description: 'Switches to a high-legibility font with wider letter spacing.',
            checked: settings.dyslexiaFont,
            onChange: function (value) { updateSettings({ dyslexiaFont: value }); }
          }),
          h(ToggleRow, {
            label: 'Larger text',
            description: 'Increases text size across the whole app.',
            checked: settings.largeText,
            onChange: function (value) { updateSettings({ largeText: value }); }
          }),
          h('div', { className: 'bg-gray-50 rounded-2xl p-4' },
            h('label', {
              htmlFor: 'custom-words',
              className: 'block font-bold text-gray-800'
            }, 'Your own spelling words'),
            h('p', { className: 'text-sm text-gray-600 mb-3' },
              'Added to Word Builder alongside the built-in list — this week\'s school words, ' +
              'family names, anything. Letters only, 2 to 8 letters each, separated by commas or spaces.'),
            h('textarea', {
              id: 'custom-words',
              value: settings.customWords || '',
              maxLength: 600,
              rows: 3,
              placeholder: 'island, bridge, autumn',
              onChange: function (event) { updateSettings({ customWords: event.target.value }); },
              className: 'w-full px-3 py-2 border-4 border-gray-200 rounded-2xl focus:outline-none focus:border-purple-400 text-sm'
            }),
            h('p', { className: 'text-xs text-gray-500 mt-2' },
              parseCustomWords(settings.customWords).length, ' word',
              parseCustomWords(settings.customWords).length === 1 ? '' : 's', ' in play')
          )
        ) : null,

        tab === 'privacy' ? h('div', { className: 'space-y-4' },
          h('div', { className: 'bg-green-50 rounded-2xl p-4' },
            h('h3', { className: 'font-bold text-green-800 mb-2' }, 'Where the data lives'),
            h('p', { className: 'text-sm text-gray-700' },
              'Everything — drawings, stories, stickers, activity — is stored only in this browser on this ' +
              'device. Nothing is uploaded, no account is created, and no third party receives it. Voice is ' +
              "spoken by the device's own speech engine; dictation may use the browser vendor's service, so " +
              "review your browser's settings if that matters to you.")
          ),
          h('div', { className: 'bg-amber-50 rounded-2xl p-4' },
            h('h3', { className: 'font-bold text-amber-800 mb-2' }, 'Before you publish this app'),
            h('ul', { className: 'text-sm text-gray-700 list-disc pl-5 space-y-1' },
              h('li', null, 'COPPA applies to under-13 users: you will need verifiable parental consent and a posted privacy policy.'),
              h('li', null, 'If you later add a server, cloud AI, or analytics, the local-only claim above stops being true and must be rewritten.'),
              h('li', null, 'Have a lawyer review consent flows and data retention before any public release.')
            )
          ),
          h('div', { className: 'bg-blue-50 rounded-2xl p-4' },
            h('h3', { className: 'font-bold text-blue-800 mb-2' }, 'Take a copy with you'),
            h('p', { className: 'text-sm text-gray-700 mb-3' },
              'Saves one file holding every drawing, story, sticker and minute recorded on this ' +
              'device. Because there is no server, this is the only way to keep the work if the ' +
              'device is replaced or its browser storage is cleared.'),
            h('button', {
              onClick: exportEverything,
              className: 'bg-blue-600 text-white font-bold py-3 px-6 rounded-full shadow'
            }, '⬇️ Export all data')
          ),
          h('div', { className: 'bg-red-50 rounded-2xl p-4' },
            h('h3', { className: 'font-bold text-red-800 mb-2' }, 'Delete everything'),
            h('p', { className: 'text-sm text-gray-700 mb-3' },
              'Removes all saved drawings, stories, stickers, and activity history from this device.'),
            h('button', {
              onClick: deleteEverything,
              className: 'bg-red-600 text-white font-bold py-3 px-6 rounded-full shadow'
            }, 'Delete all child data')
          )
        ) : null
      )
    );
  }

  function ParentArea(props) {
    var unlockedState = useState(false);
    var unlocked = unlockedState[0], setUnlocked = unlockedState[1];

    if (!unlocked) {
      return h(ParentGate, {
        onCancel: props.onClose,
        onUnlocked: function () { setUnlocked(true); }
      });
    }
    return h(ParentDashboard, {
      userName: props.userName,
      settings: props.settings,
      updateSettings: props.updateSettings,
      grantedMinutes: props.grantedMinutes,
      onDataCleared: props.onDataCleared,
      onClose: props.onClose
    });
  }

  /* ================================================================== *
   * App
   * ================================================================== */

  function App() {
    var screenState = useState('home');
    var nameState = useState(function () { return readJSON(KEYS.name, '') || ''; });
    var listeningState = useState(false);
    var parentOpenState = useState(false);
    var settingsState = useState(loadSettings);
    var grantState = useState(function () {
      var grants = readJSON(KEYS.grants, {});
      return (grants && grants[todayKey()]) || 0;
    });

    var screen = screenState[0], setScreen = screenState[1];
    var userName = nameState[0], setUserName = nameState[1];
    var listening = listeningState[0], setListening = listeningState[1];
    var parentOpen = parentOpenState[0], setParentOpen = parentOpenState[1];
    var settings = settingsState[0], setSettings = settingsState[1];
    var grantedMinutes = grantState[0], setGrantedMinutes = grantState[1];

    var minutesState = useMinutesToday();
    var minutesToday = minutesState[0];
    var setMinutesToday = minutesState[1];

    var recognitionRef = useRef(null);

    // Accessibility and mute settings are side effects on the document and the
    // audio layer, so they are applied whenever settings change.
    useEffect(function () {
      applySettingsToDocument(settings);
      setAudioMuted(!settings.soundEnabled);
      writeJSON(KEYS.settings, settings);
    }, [settings]);

    var updateSettings = useCallback(function (patch) {
      setSettings(function (current) {
        var next = {};
        Object.keys(current).forEach(function (key) { next[key] = current[key]; });
        Object.keys(patch).forEach(function (key) { next[key] = patch[key]; });
        return next;
      });
    }, []);

    // `speak` must keep the same identity for the life of the app. Activities
    // list it in their mount-effect deps, so a `speak` that changed when the
    // voice toggle flipped would re-run those effects: Memory Match re-dealt,
    // Word Builder jumped to a new word, Color Simon restarted — mid-game, from
    // a switch in the parent panel. The live setting is read through a ref.
    var voiceRef = useRef(settings.voiceEnabled);
    useEffect(function () {
      voiceRef.current = settings.voiceEnabled;
      if (!settings.voiceEnabled && speechSupported()) window.speechSynthesis.cancel();
    }, [settings.voiceEnabled]);

    var speak = useCallback(function (text) {
      if (!voiceRef.current || !speechSupported() || !text) return;
      try {
        window.speechSynthesis.cancel();
        var utterance = new SpeechSynthesisUtterance(text);
        var voice = chooseVoice();
        if (voice) utterance.voice = voice;
        utterance.rate = 0.9;
        utterance.pitch = 1;
        utterance.volume = 0.9;
        window.speechSynthesis.speak(utterance);
      } catch (err) {
        /* speech is an enhancement; never let it break a screen */
      }
    }, []);

    // Stop any in-flight speech when the screen changes, so a new screen never
    // talks over the previous one.
    useEffect(function () {
      return function () {
        if (speechSupported()) window.speechSynthesis.cancel();
      };
    }, [screen]);

    useEffect(function () {
      return function () {
        if (recognitionRef.current) {
          try { recognitionRef.current.stop(); } catch (err) { /* already stopped */ }
        }
      };
    }, []);

    function handleVoiceCommand(transcript) {
      if (/draw|paint/.test(transcript)) {
        setScreen('draw');
        speak('Opening the drawing studio! Get ready to create!');
      } else if (/game|play/.test(transcript)) {
        setScreen('games');
        speak("Let's play some games!");
      } else if (/story|read/.test(transcript)) {
        setScreen('story');
        speak('Time for a story adventure!');
      } else if (/sticker/.test(transcript)) {
        setScreen('stickers');
        speak('Here are your stickers!');
      } else if (/home|back/.test(transcript)) {
        setScreen('home');
        speak('Going back home!');
      } else {
        speak("I didn't understand that. Try saying draw, games, or story!");
      }
    }

    function startListening() {
      var Recognition = SpeechRecognitionCtor();
      if (!Recognition) {
        // Spoken, not an alert() — a modal dialog is a hostile thing to put in
        // front of a six-year-old, and every screen is reachable by tapping.
        speak('Talking is not available on this device. You can tap the buttons instead!');
        return;
      }

      var recognition = new Recognition();
      recognitionRef.current = recognition;
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';
      recognition.onstart = function () { setListening(true); };
      recognition.onresult = function (event) {
        handleVoiceCommand(event.results[0][0].transcript.toLowerCase());
      };
      recognition.onerror = function () { setListening(false); };
      recognition.onend = function () {
        setListening(false);
        recognitionRef.current = null;
      };

      try {
        recognition.start();
      } catch (err) {
        setListening(false);
      }
    }

    function grantExtraTime() {
      var grants = readJSON(KEYS.grants, {});
      if (!grants || typeof grants !== 'object') grants = {};
      var key = todayKey();
      grants[key] = (grants[key] || 0) + 15;
      writeJSON(KEYS.grants, grants);
      setGrantedMinutes(grants[key]);
      speak('You have more time. Have fun!');
    }

    if (!userName) {
      return h(NameScreen, {
        speak: speak,
        onNamed: function (name) { setUserName(name); }
      });
    }

    var limit = settings.dailyLimitMinutes;
    var allowance = limit > 0 ? limit + grantedMinutes : Infinity;
    var minutesLeft = allowance - minutesToday;

    if (limit > 0 && minutesLeft <= 0) {
      return h(TimeUpScreen, {
        userName: userName,
        minutesToday: minutesToday,
        speak: speak,
        onGrantTime: grantExtraTime
      });
    }

    var activeGame = null;
    for (var i = 0; i < GAMES.length; i++) {
      if (GAMES[i].id === screen) { activeGame = GAMES[i]; break; }
    }

    var body;
    if (activeGame) {
      body = h(activeGame.Screen, {
        speak: speak,
        settings: settings,
        onBack: function () { setScreen('games'); }
      });
    } else if (screen === 'draw') {
      body = h(DrawingStudio, { speak: speak, onBack: function () { setScreen('home'); } });
    } else if (screen === 'games') {
      body = h(GamesMenu, { speak: speak, onNavigate: setScreen });
    } else if (screen === 'story') {
      body = h(StoryTime, { speak: speak, onNavigate: setScreen });
    } else if (screen === 'stickers') {
      body = h(StickerShelf, { speak: speak, onBack: function () { setScreen('games'); } });
    } else {
      body = h(HomeScreen, {
        userName: userName,
        speak: speak,
        isListening: listening,
        onNavigate: setScreen,
        onStartListening: startListening,
        onOpenParentArea: function () { setParentOpen(true); }
      });
    }

    return h('div', { className: 'app-container' },
      limit > 0 && minutesLeft <= 5
        ? h(WindDownBanner, { minutesLeft: minutesLeft })
        : null,
      body,
      parentOpen ? h(ParentArea, {
        userName: userName,
        settings: settings,
        updateSettings: updateSettings,
        grantedMinutes: grantedMinutes,
        onDataCleared: function () {
          setMinutesToday(0);
          setGrantedMinutes(0);
        },
        onClose: function () { setParentOpen(false); }
      }) : null
    );
  }

  /* ------------------------------------------------------------------ *
   * Mount
   * ------------------------------------------------------------------ */

  // React 18's concurrent root. ReactDOM.render still exists but is a
  // deprecated legacy path that opts out of concurrent features.
  ReactDOM.createRoot(document.getElementById('root')).render(h(App, null));
})();
