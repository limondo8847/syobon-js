// ==========================================================================
//  dxlib.js  —  OpenSyobonAction の DxLib.h / DxLib.cpp (SDL 1.2 版) の移植
//  + main.cpp 内の描画・音まわりのサブ関数 (setcolor, drawimage, str, ot ...)
//
//  SDL_Surface  -> { canvas, w, h }  (カラーキー 0x99FFFF は透明化済み)
//  SDL_mixer    -> Web Audio API (SE は 8 チャンネル、BGM はループ再生)
//  SDL_ttf      -> Canvas の fillText を 2 値化して "Solid" 描画を再現
//  SDL_gfx      -> 1px 単位の自前ラスタライザ (アンチエイリアス無し)
// ==========================================================================
"use strict";

const TRUE = 1, FALSE = 0;

// --- C の算術ヘルパ (translate.py が生成するコードが使う) -------------------
function idiv(a, b) { return (a / b) | 0; }                 // int / int
const cos = Math.cos, sin = Math.sin, abs = Math.abs;

// int a[n][m] 等のグローバル配列
function carray(ty, ...dims) {
    const make = (d) => {
        const n = dims[d];
        if (d < dims.length - 1) return Array.from({ length: n }, () => make(d + 1));
        switch (ty) {
            case 'i32': return new Int32Array(n);
            case 'u8': return new Uint8Array(n);
            case 'f64': case 'num': return new Float64Array(n);
            case 'str': return new Array(n).fill('');
            default: return new Array(n).fill(null);
        }
    };
    return make(0);
}

// byte stagedatex[17][1001] = {{...},{...}};
function mkstage(rows) {
    const a = [];
    for (let i = 0; i < 17; i++) {
        const r = new Uint8Array(1001);
        if (rows[i]) r.set(rows[i]);
        a.push(r);
    }
    return a;
}

// exit(0) の代わり (呼ばれた時点で実行を打ち切る)
class ExitSignal { }
function end() { throw new ExitSignal(); }

// --------------------------------------------------------------------------
//  DxLib_Init / 画面
// --------------------------------------------------------------------------
const SCREEN_W = 480, SCREEN_H = 420;
let screen = null;        // バックバッファ { canvas, ctx }
let displayCanvas = null; // 実際に見えるキャンバス (ScreenFlip でコピー)
let displayCtx = null;
let sound = true;

function DxLib_Init() {
    displayCanvas = document.getElementById('screen');
    displayCanvas.width = SCREEN_W;
    displayCanvas.height = SCREEN_H;
    displayCtx = displayCanvas.getContext('2d');
    const c = document.createElement('canvas');
    c.width = SCREEN_W; c.height = SCREEN_H;
    const ctx = c.getContext('2d', { willReadFrequently: false });
    ctx.imageSmoothingEnabled = false;
    screen = { canvas: c, ctx, w: SCREEN_W, h: SCREEN_H };
    document.title = 'Syobon Action (しょぼんのアクション)';
    for (const f in font) delete font[f];
    initInput();
    if (sound) initAudio();
    return 0;
}

function ScreenFlip() {
    displayCtx.drawImage(screen.canvas, 0, 0);
    return 0;
}

const t0 = performance.now();
function GetNowCount() { return Math.floor(performance.now() - t0); }

// --------------------------------------------------------------------------
//  色 / 図形 (SDL_gfx 互換)
// --------------------------------------------------------------------------
function GetColor(r, g, b) { return ((r & 255) << 16) | ((g & 255) << 8) | (b & 255); }

let _css = 'rgb(0,0,0)', _cssSrc = -1;
function gfxcss() {
    // gfxcolor = r<<24 | g<<16 | b<<8 | 0xFF
    if (gfxcolor !== _cssSrc) {
        const c = gfxcolor >>> 0;
        _css = `rgb(${(c >>> 24) & 255},${(c >>> 16) & 255},${(c >>> 8) & 255})`;
        _cssSrc = gfxcolor;
    }
    return _css;
}
function colcss(c) { return `rgb(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255})`; }

function _px(x, y) { screen.ctx.fillRect(x, y, 1, 1); }
function _hline(x1, x2, y) {
    if (x1 > x2) { const t = x1; x1 = x2; x2 = t; }
    screen.ctx.fillRect(x1, y, x2 - x1 + 1, 1);
}
function _vline(x, y1, y2) {
    if (y1 > y2) { const t = y1; y1 = y2; y2 = t; }
    screen.ctx.fillRect(x, y1, 1, y2 - y1 + 1);
}

function pixelColor(scr, x, y, c) { screen.ctx.fillStyle = gfxcss(); _px(x, y); }

function lineColor(scr, x1, y1, x2, y2, c) {
    const ctx = screen.ctx; ctx.fillStyle = gfxcss();
    if (x1 === x2) { _vline(x1, y1, y2); return; }
    if (y1 === y2) { _hline(x1, x2, y1); return; }
    // Bresenham
    let dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);
    const sx = x1 < x2 ? 1 : -1, sy = y1 < y2 ? 1 : -1;
    let err = dx - dy, x = x1, y = y1;
    for (;;) {
        _px(x, y);
        if (x === x2 && y === y2) break;
        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; x += sx; }
        if (e2 < dx) { err += dx; y += sy; }
    }
}

function rectangleColor(scr, x1, y1, x2, y2, c) {
    screen.ctx.fillStyle = gfxcss();
    if (x1 === x2 && y1 === y2) { _px(x1, y1); return; }
    if (x1 === x2) { _vline(x1, y1, y2); return; }
    if (y1 === y2) { _hline(x1, x2, y1); return; }
    if (x1 > x2) { const t = x1; x1 = x2; x2 = t; }
    if (y1 > y2) { const t = y1; y1 = y2; y2 = t; }
    _hline(x1, x2, y1); _hline(x1, x2, y2);
    _vline(x1, y1, y2); _vline(x2, y1, y2);
}

function boxColor(scr, x1, y1, x2, y2, c) {
    if (x1 > x2) { const t = x1; x1 = x2; x2 = t; }
    if (y1 > y2) { const t = y1; y1 = y2; y2 = t; }
    screen.ctx.fillStyle = gfxcss();
    screen.ctx.fillRect(x1, y1, x2 - x1 + 1, y2 - y1 + 1);
}

// SDL_gfx ellipseColor の整数アルゴリズム
function ellipseColor(scr, x, y, rx, ry, c) {
    if (rx < 0 || ry < 0) return;
    screen.ctx.fillStyle = gfxcss();
    if (rx === 0) { _vline(x, y - ry, y + ry); return; }
    if (ry === 0) { _hline(x - rx, x + rx, y); return; }
    let ix, iy, h, i, j, k, oh = 0xFFFF, oi = 0xFFFF, oj = 0xFFFF, ok = 0xFFFF;
    const P = _px;
    if (rx > ry) {
        ix = 0; iy = rx * 64;
        do {
            h = (ix + 32) >> 6; i = (iy + 32) >> 6;
            j = idiv(h * ry, rx); k = idiv(i * ry, rx);
            if (((ok !== k) && (oj !== k)) || ((oj !== j) && (ok !== j)) || (k !== j)) {
                if (k > 0) { P(x - h, y + k); P(x + h, y + k); P(x - h, y - k); P(x + h, y - k); }
                else { P(x - h, y); P(x + h, y); }
                ok = k;
                if (j > 0) { P(x - i, y + j); P(x + i, y + j); P(x - i, y - j); P(x + i, y - j); }
                else { P(x - i, y); P(x + i, y); }
                oj = j;
            }
            ix = ix + idiv(iy, rx); iy = iy - idiv(ix, rx);
        } while (i > h);
    } else {
        ix = 0; iy = ry * 64;
        do {
            h = (ix + 32) >> 6; i = (iy + 32) >> 6;
            j = idiv(h * rx, ry); k = idiv(i * rx, ry);
            if (((oi !== i) && (oh !== i)) || ((oh !== h) && (oi !== h) && (i !== h))) {
                if (i > 0) { P(x - j, y + i); P(x + j, y + i); P(x - j, y - i); P(x + j, y - i); }
                else { P(x - j, y); P(x + j, y); }
                oi = i;
                if (h > 0) { P(x - k, y + h); P(x + k, y + h); P(x - k, y - h); P(x + k, y - h); }
                else { P(x - k, y); P(x + k, y); }
                oh = h;
            }
            ix = ix + idiv(iy, ry); iy = iy - idiv(ix, ry);
        } while (i > h);
    }
}

// SDL_gfx filledEllipseColor の整数アルゴリズム
function filledEllipseColor(scr, x, y, rx, ry, c) {
    if (rx < 0 || ry < 0) return;
    screen.ctx.fillStyle = gfxcss();
    if (rx === 0) { _vline(x, y - ry, y + ry); return; }
    if (ry === 0) { _hline(x - rx, x + rx, y); return; }
    let ix, iy, h, i, j, k, oh = 0xFFFF, oi = 0xFFFF, oj = 0xFFFF, ok = 0xFFFF;
    const H = _hline;
    if (rx > ry) {
        ix = 0; iy = rx * 64;
        do {
            h = (ix + 32) >> 6; i = (iy + 32) >> 6;
            j = idiv(h * ry, rx); k = idiv(i * ry, rx);
            if ((ok !== k) && (oj !== k)) {
                if (k > 0) { H(x - h, x + h, y + k); H(x - h, x + h, y - k); } else H(x - h, x + h, y);
                ok = k;
            }
            if ((oj !== j) && (ok !== j) && (k !== j)) {
                if (j > 0) { H(x - i, x + i, y + j); H(x - i, x + i, y - j); } else H(x - i, x + i, y);
                oj = j;
            }
            ix = ix + idiv(iy, rx); iy = iy - idiv(ix, rx);
        } while (i > h);
    } else {
        ix = 0; iy = ry * 64;
        do {
            h = (ix + 32) >> 6; i = (iy + 32) >> 6;
            j = idiv(h * rx, ry); k = idiv(i * rx, ry);
            if ((oi !== i) && (oh !== i)) {
                if (i > 0) { H(x - j, x + j, y + i); H(x - j, x + j, y - i); } else H(x - j, x + j, y);
                oi = i;
            }
            if ((oh !== h) && (oi !== h) && (i !== h)) {
                if (h > 0) { H(x - k, x + k, y + h); H(x - k, x + k, y - h); } else H(x - k, x + k, y);
                oh = h;
            }
            ix = ix + idiv(iy, ry); iy = iy - idiv(ix, ry);
        } while (i > h);
    }
}

function SDL_FillRect(scr, rect, c) {
    screen.ctx.fillStyle = colcss(c);
    screen.ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
}

// --------------------------------------------------------------------------
//  画像 (SDL_Surface)
// --------------------------------------------------------------------------
const images = {};   // ファイル名 -> HTMLImageElement (preload 済み)

function newSurface(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, w); c.height = Math.max(1, h);
    return { canvas: c, w, h, _flip: null, _rot: null };
}

// 透過色 (9*16+9, 255, 255) を抜く
function applyColorKey(s) {
    const ctx = s.canvas.getContext('2d');
    const im = ctx.getImageData(0, 0, s.canvas.width, s.canvas.height);
    const d = im.data;
    for (let p = 0; p < d.length; p += 4) {
        if (d[p] === 153 && d[p + 1] === 255 && d[p + 2] === 255) d[p + 3] = 0;
    }
    ctx.putImageData(im, 0, 0);
}

//Noticably different than the original
function LoadGraph(filename) {
    const img = images[filename];
    if (!img) throw new Error('Error: Unable to load ' + filename);
    const s = newSurface(img.width, img.height);
    s.canvas.getContext('2d').drawImage(img, 0, 0);
    return s;
}

function DerivationGraph(srcx, srcy, width, height, src) {
    // SDL_CreateRGBSurface は 0 (黒) で初期化される → 範囲外は黒のまま
    const s = newSurface(width, height);
    const ctx = s.canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    // 元画像の範囲内だけをコピー (SDL_BlitSurface のクリッピング)
    const x0 = Math.max(0, srcx), y0 = Math.max(0, srcy);
    const x1 = Math.min(src.w, srcx + width), y1 = Math.min(src.h, srcy + height);
    if (x1 > x0 && y1 > y0)
        ctx.drawImage(src.canvas, x0, y0, x1 - x0, y1 - y0, x0 - srcx, y0 - srcy, x1 - x0, y1 - y0);
    applyColorKey(s);
    return s;
}

function DrawGraphZ(a, b, mx) {
    if (mx) screen.ctx.drawImage(mx.canvas, 0, 0, mx.w, mx.h, a, b, mx.w, mx.h);
}
function DrawGraph(a, b, mx, z) { DrawGraphZ(a, b, mx); }

function DrawTurnGraphZ(a, b, mx) {
    if (!mx) return;
    if (!mx._flip) {
        const f = newSurface(mx.w, mx.h), c = f.canvas.getContext('2d');
        c.translate(mx.w, 0); c.scale(-1, 1); c.drawImage(mx.canvas, 0, 0);
        mx._flip = f;
    }
    screen.ctx.drawImage(mx._flip.canvas, 0, 0, mx.w, mx.h, a, b, mx.w, mx.h);
}
function DrawTurnGraph(a, b, mx, z) { DrawTurnGraphZ(a, b, mx); }

// rotozoomSurface(mx, 180, 1, 0) を中心 (a, b) に描く
function DrawVertTurnGraph(a, b, mx) {
    if (!mx) return;
    if (!mx._rot) {
        const f = newSurface(mx.w, mx.h), c = f.canvas.getContext('2d');
        c.translate(mx.w, mx.h); c.rotate(Math.PI); c.drawImage(mx.canvas, 0, 0);
        mx._rot = f;
    }
    screen.ctx.drawImage(mx._rot.canvas, 0, 0, mx.w, mx.h, a - (mx.w >> 1), b - (mx.h >> 1), mx.w, mx.h);
}

function SDL_FreeSurface(s) { }

// --------------------------------------------------------------------------
//  フォント (SDL_ttf, TTF_RenderUTF8_Solid)
// --------------------------------------------------------------------------
const FONT_MAX = 64;
const font = [];
const FONT_FAMILY = 'SazanamiGothicSyobon';
// sazanami-gothic.ttf: unitsPerEm 1024, ascender 1019, descender -208
const FONT_UPEM = 1024, FONT_ASC = 1019, FONT_DESC = -208;
let fontsize = 0;
const DX_FONTTYPE_NORMAL = 0, DX_FONTTYPE_EDGE = 1;
let fontType = DX_FONTTYPE_NORMAL;

function SetFontSize(size) {
    fontsize = size & 255;
    if (font[fontsize] == null) {
        // FreeType: FT_CEIL(FT_MulFix(ascender, scale))
        const asc = Math.ceil(FONT_ASC * fontsize / FONT_UPEM);
        const desc = Math.ceil(FONT_DESC * fontsize / FONT_UPEM);
        font[fontsize] = { size: fontsize, ascent: asc, height: asc - desc + 1, cache: new Map() };
    }
}
function ChangeFontType(type) { fontType = type; }
function SetFontThickness(f) { }   // UNIMPLEMENTED (DxLib.h でも空マクロ)

const _measure = document.createElement('canvas').getContext('2d');

// 文字列を 2 値 (アンチエイリアス無し) でレンダリングした Surface を返す
function TTF_RenderUTF8_Solid(f, text, c) {
    if (!text) return null;
    const key = c + '\u0000' + text;
    let s = f.cache.get(key);
    if (s !== undefined) return s;
    const css = `${f.size}px "${FONT_FAMILY}"`;
    _measure.font = css;
    const w = Math.ceil(_measure.measureText(text).width);
    if (w <= 0) { f.cache.set(key, null); return null; }
    s = newSurface(w, f.height);
    const ctx = s.canvas.getContext('2d');
    ctx.font = css;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#000';
    ctx.fillText(text, 0, f.ascent);
    const im = ctx.getImageData(0, 0, s.canvas.width, s.canvas.height), d = im.data;
    const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
    for (let p = 0; p < d.length; p += 4) {
        if (d[p + 3] >= 128) { d[p] = r; d[p + 1] = g; d[p + 2] = b; d[p + 3] = 255; }
        else d[p + 3] = 0;
    }
    ctx.putImageData(im, 0, 0);
    f.cache.set(key, s);
    return s;
}

function DrawString(a, b, x, c) {
    const f = font[fontsize];
    const rendered = TTF_RenderUTF8_Solid(f, x, c & 0xFFFFFF);
    if (fontType === DX_FONTTYPE_EDGE) {
        const shadow = TTF_RenderUTF8_Solid(f, x, 0);
        DrawGraphZ(a - 1, b - 1, shadow);
        DrawGraphZ(a, b - 1, shadow);
        DrawGraphZ(a + 1, b - 1, shadow);
        DrawGraphZ(a - 1, b, shadow);
        DrawGraphZ(a + 1, b, shadow);
        DrawGraphZ(a - 1, b + 1, shadow);
        DrawGraphZ(a, b + 1, shadow);
        DrawGraphZ(a + 1, b + 1, shadow);
    }
    DrawGraphZ(a, b, rendered);
}

function DrawFormatString(a, b, color, str, ...args) {
    let i = 0;
    const s = str.replace(/%([ds%])/g, (m, t) => t === '%' ? '%' : String(t === 'd' ? (args[i++] | 0) : args[i++]));
    DrawString(a, b, s, color);
}

// --------------------------------------------------------------------------
//  キー入力 (SDL のイベントキューを再現)
// --------------------------------------------------------------------------
const KEY_INPUT_ESCAPE = 'Escape', KEY_INPUT_LEFT = 'ArrowLeft', KEY_INPUT_RIGHT = 'ArrowRight',
    KEY_INPUT_DOWN = 'ArrowDown', KEY_INPUT_UP = 'ArrowUp', KEY_INPUT_F1 = 'F1',
    KEY_INPUT_O = 'KeyO', KEY_INPUT_Z = 'KeyZ', KEY_INPUT_RETURN = 'Enter', KEY_INPUT_SPACE = 'Space',
    KEY_INPUT_1 = 'Digit1', KEY_INPUT_2 = 'Digit2', KEY_INPUT_3 = 'Digit3', KEY_INPUT_4 = 'Digit4',
    KEY_INPUT_5 = 'Digit5', KEY_INPUT_6 = 'Digit6', KEY_INPUT_7 = 'Digit7', KEY_INPUT_8 = 'Digit8',
    KEY_INPUT_9 = 'Digit9', KEY_INPUT_0 = 'Digit0';
const SDLK_SEMICOLON = 'Semicolon';

// joyconfig.h
const JOYSTICK_XAXIS = 0, JOYSTICK_YAXIS = 1, JOYSTICK_JUMP = 1;
const joystick = { index: 0 };

const keysHeld = Object.create(null);
const eventQueue = [];
let ex = false;
let waitKeyWaiter = null;

const BLOCK_DEFAULT = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'F1', 'Enter', 'Semicolon']);

function initInput() {
    window.addEventListener('keydown', (e) => {
        if (BLOCK_DEFAULT.has(e.code)) e.preventDefault();
        resumeAudio();
        if (e.repeat) return;           // SDL 1.2 はキーリピート無効
        eventQueue.push({ type: 'down', code: e.code });
        if (waitKeyWaiter) waitKeyWaiter();
    });
    window.addEventListener('keyup', (e) => {
        if (BLOCK_DEFAULT.has(e.code)) e.preventDefault();
        eventQueue.push({ type: 'up', code: e.code });
    });
    window.addEventListener('pointerdown', resumeAudio);
    window.addEventListener('blur', () => {
        // フォーカスが外れたら keyup が来ないので全部離す
        for (const k in keysHeld) if (keysHeld[k]) eventQueue.push({ type: 'up', code: k });
    });
}

// ゲームパッド: SDL_JOYAXISMOTION を値の変化で発生させる
const padAxis = [0, 0];
function pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const p = pads && pads[0];
    if (!p) return;
    for (const axis of [JOYSTICK_XAXIS, JOYSTICK_YAXIS]) {
        const raw = p.axes[axis] || 0;
        const v = raw < -0.5 ? -1 : raw > 0.5 ? 1 : 0;
        if (v === padAxis[axis]) continue;
        padAxis[axis] = v;
        eventQueue.push({ type: 'axis', axis, value: v });
    }
}

function UpdateKeys() {
    pollGamepad();
    while (eventQueue.length) {
        const event = eventQueue.shift();
        switch (event.type) {
            case 'down': keysHeld[event.code] = true; break;
            case 'up': keysHeld[event.code] = false; break;
            case 'axis':
                if (event.axis === JOYSTICK_XAXIS) {
                    if (event.value < 0) keysHeld[KEY_INPUT_LEFT] = true;
                    else if (event.value > 0) keysHeld[KEY_INPUT_RIGHT] = true;
                    else { keysHeld[KEY_INPUT_LEFT] = false; keysHeld[KEY_INPUT_RIGHT] = false; }
                } else if (event.axis === JOYSTICK_YAXIS) {
                    if (event.value < 0) keysHeld[KEY_INPUT_UP] = true;
                    else if (event.value > 0) keysHeld[KEY_INPUT_DOWN] = true;
                    else { keysHeld[KEY_INPUT_UP] = false; keysHeld[KEY_INPUT_DOWN] = false; }
                }
                break;
        }
    }
}

function ProcessMessage() { return ex ? 1 : 0; }

function CheckHitKey(key) {
    if (key === KEY_INPUT_Z && keysHeld[SDLK_SEMICOLON]) return 1;
    return keysHeld[key] ? 1 : 0;
}

// SDL_PollEvent をキーが押されるまで回す (途中のイベントは捨てられる)
function WaitKey() {
    return new Promise((resolve) => {
        const check = () => {
            while (eventQueue.length) {
                const ev = eventQueue.shift();
                if (ev.type === 'down') { waitKeyWaiter = null; resolve(ev.code); return; }
            }
            waitKeyWaiter = check;
        };
        check();
    });
}

function SDL_JoystickGetButton(js, button) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const p = pads && pads[js.index];
    return p && p.buttons[button] && p.buttons[button].pressed ? 1 : 0;
}
function SDL_JoystickClose(js) { }

// --------------------------------------------------------------------------
//  サウンド (SDL_mixer)
// --------------------------------------------------------------------------
const DX_PLAYTYPE_LOOP = -1, DX_PLAYTYPE_BACK = 0;
const MIX_MAX_VOLUME = 128, MIX_CHANNELS = 8;
const audioData = {};   // ファイル名 -> ArrayBuffer (preload 済み)
let actx = null, musicGain = null, seGain = null;
const channels = new Array(MIX_CHANNELS).fill(null);
let musicSrc = null;

function initAudio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { sound = false; return; }
    actx = new AC();
    musicGain = actx.createGain(); musicGain.connect(actx.destination);
    seGain = actx.createGain(); seGain.connect(actx.destination);
}
function resumeAudio() { if (actx && actx.state === 'suspended') actx.resume(); }

async function decodeAudio(name) {
    const buf = audioData[name];
    if (!buf) return null;
    try {
        return await actx.decodeAudioData(buf.slice(0));
    } catch (e) {
        console.error('Error: Unable to load sound ' + name, e);
        return null;
    }
}

function LoadSoundMem(f) {
    if (!sound) return null;
    return { name: f, buffer: null, kind: 'chunk' };
}
function LoadMusicMem(f) {
    if (!sound) return null;
    return { name: f, buffer: null, kind: 'music' };
}
// loadg() 後にまとめてデコード
async function decodeAllSounds() {
    if (!sound) return;
    const all = [...oto, ...otom].filter((x) => x && !x.buffer);
    await Promise.all(all.map(async (s) => { s.buffer = await decodeAudio(s.name); }));
}

// Mix_PlayChannel(-1, s, loops)
function PlaySoundMem(s, l) {
    if (!sound || !s || !s.buffer) return;
    let ch = channels.indexOf(null);
    if (ch < 0) return;     // 空きチャンネル無し → 鳴らない
    const src = actx.createBufferSource();
    src.buffer = s.buffer;
    src.loop = (l === -1);
    src.connect(seGain);
    channels[ch] = src;
    src.onended = () => { if (channels[ch] === src) channels[ch] = null; };
    src.start();
}
function CheckSoundMem(s) { return !s ? 1 : 0; }
function StopSoundMem(s) { }               // DxLib.h では空マクロ
function ChangeVolumeSoundMem(v, s) { }    // DxLib.h では空マクロ

function Mix_HaltChannel(c) {
    for (let i = 0; i < MIX_CHANNELS; i++) {
        const src = channels[i];
        if (src && (c === -1 || c === i)) { channels[i] = null; try { src.stop(); } catch (e) { } }
    }
}
function Mix_PlayMusic(m, loops) {
    if (!sound || !m || !m.buffer) return;
    Mix_HaltMusic();
    const src = actx.createBufferSource();
    src.buffer = m.buffer;
    src.loop = (loops === -1);
    src.connect(musicGain);
    src.start();
    musicSrc = src;
}
function Mix_HaltMusic() {
    if (musicSrc) { try { musicSrc.stop(); } catch (e) { } musicSrc = null; }
}
function Mix_VolumeMusic(v) { if (musicGain) musicGain.gain.value = v / MIX_MAX_VOLUME; }
function Mix_FreeMusic(m) { }
function Mix_FreeChunk(c) { }

// ==========================================================================
//  main.cpp のサブ関数 (SDL 依存部分)
// ==========================================================================

//タイマー測定
let frameTime = 33;
function wait2(stime, etime, FLAME_TIME) {
    // if (etime - stime < FLAME_TIME) wait(FLAME_TIME - (etime - stime));
    // → 待ち時間はメインループ側 (nextFrame) で、絶対時刻基準の固定ステップとして処理
    frameTime = FLAME_TIME;
}

//乱数作成
function rand(Rand) {
    return Math.floor(Math.random() * 2147483648) % Rand;
}

//終了
function deinit() {
    setc0();
    FillScreen();
    DrawString(200, 200, 'EXITING...', GetColor(255, 255, 255));
    ScreenFlip();
    Mix_HaltChannel(-1);
    Mix_HaltMusic();
    if (actx) actx.close();
}

//画像関係
//色かえ(指定)
function setcolor(red, green, blue) {
    color = GetColor(red, green, blue);
    gfxcolor = ((red << 8 * 3) | (green << 8 * 2) | (blue << 8) | 0xFF) >>> 0;
}
//色かえ(黒)(白)
function setc0() { setcolor(0, 0, 0); }
function setc1() { setcolor(255, 255, 255); }
//点
function drawpixel(a, b) { pixelColor(screen, a, b, gfxcolor); }
//線
function drawline(a, b, c, d) { lineColor(screen, a, b, c, d, gfxcolor); }
//四角形(塗り無し)
function drawrect(a, b, c, d) { rectangleColor(screen, a, b, a + c - 1, b + d - 1, gfxcolor); }
//四角形(塗り有り)
function fillrect(a, b, c, d) { boxColor(screen, a, b, a + c - 1, b + d - 1, gfxcolor); }
//円(塗り無し)
function drawarc(a, b, c, d) { ellipseColor(screen, a, b, c, d, gfxcolor); }
//円(塗り有り)
function fillarc(a, b, c, d) { filledEllipseColor(screen, a, b, c, d, gfxcolor); }
function FillScreen() { SDL_FillRect(screen, 0, color); }

//画像の読み込み
function loadimage(a, x, y, r, z) {
    if (arguments.length === 1) return LoadGraph(a);
    return DerivationGraph(x, y, r, z, a);
}

//画像表示
function drawimage(mx, a, b, c, d, e, f) {
    if (arguments.length <= 3) {
        if (mirror == 0) DrawGraph(a, b, mx, TRUE);
        if (mirror == 1) DrawTurnGraph(a, b, mx, TRUE);
        return;
    }
    if (!mx) return;
    const m = DerivationGraph(c, d, e, f, mx);
    if (mirror == 0) DrawGraph(a, b, m, TRUE);
    if (mirror == 1) DrawTurnGraph(a, b, m, TRUE);
}

//文字
function str(x, a, b) {
    DrawString(a, b, x, color);
    xx[2] = 4;
}

//文字ラベル変更 / フォント変更
function setfont(x, y) {
    if (arguments.length === 1) return;   // setfont(int a) は中身なし
    SetFontSize(x);
    SetFontThickness(y);
}

//音楽再生
function ot(x) { PlaySoundMem(x, DX_PLAYTYPE_BACK); }

//BGM変更
function bgmchange(x) {
    Mix_HaltMusic();
    otom[0] = x;
    Mix_PlayMusic(otom[0], -1);
    if (x == otom[2]) Mix_VolumeMusic(idiv(MIX_MAX_VOLUME * 40, 100));
    else Mix_VolumeMusic(idiv(MIX_MAX_VOLUME * 50, 100));
}

// ==========================================================================
//  main()
// ==========================================================================
function parseArgs() {
    const q = new URLSearchParams(location.search);
    if (q.has('nosound')) sound = false;
}

// wait2() の SDL_Delay 相当。
// 「前フレーム開始 + 33ms」ではなく絶対時刻 (nextTime += 33ms) で待つので、
// 画面のリフレッシュ周期とのズレや揺らぎで遅くならない。
// 描画は requestAnimationFrame に合わせ、rAF が間引かれている環境 (省電力・
// 非アクティブ等) では setTimeout で補う。
let nextTime = -1;
function nextFrame(period) {
    const now = performance.now();
    if (nextTime < 0) nextTime = now;
    nextTime += period;
    if (now - nextTime > 250) nextTime = now;   // 大きく遅れた (WaitKey 等) ら追いつかずに仕切り直す
    return new Promise((resolve) => {
        let done = false;
        const ready = () => {
            if (done) return true;
            if (performance.now() >= nextTime - 1) { done = true; resolve(); return true; }
            return false;
        };
        if (ready()) return;                      // 遅れている時は即次フレーム
        const raf = () => { if (!ready()) requestAnimationFrame(raf); };
        requestAnimationFrame(raf);
        const tmo = () => { if (!ready()) setTimeout(tmo, Math.max(1, nextTime - performance.now() + 6)); };
        setTimeout(tmo, Math.max(1, nextTime - performance.now() + 6));
    });
}

async function main() {
    parseArgs();
    if (DxLib_Init() == -1) return 1;

    await preloadAssets();

    //全ロード
    loadg();
    await decodeAllSounds();
    const loading = document.getElementById('loading');
    if (loading) loading.remove();

    //フォント
    SetFontSize(16);

    //ループ
    try {
        while (ProcessMessage() == 0 && CheckHitKey(KEY_INPUT_ESCAPE) == 0) {
            UpdateKeys();
            maint = 0;
            await Mainprogram();
            if (maint == 3) break;
            await nextFrame(frameTime);
        }
        //ＤＸライブラリ使用の終了処理
        end();
    } catch (e) {
        if (!(e instanceof ExitSignal)) throw e;
    }
    deinit();
}

// アセット (js/assets.js の base64) を読み込む
async function preloadAssets() {
    const A = window.SYOBON_ASSETS;
    const jobs = [];
    for (const name in A) {
        const { type, data } = A[name];
        if (type === 'image') {
            jobs.push(new Promise((res, rej) => {
                const img = new Image();
                img.onload = () => { images[name] = img; res(); };
                img.onerror = () => rej(new Error('Error: Unable to load ' + name));
                img.src = 'data:image/png;base64,' + data;
            }));
        } else if (type === 'audio') {
            const bin = atob(data), u8 = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
            audioData[name] = u8.buffer;
        } else if (type === 'font') {
            const ff = new FontFace(FONT_FAMILY, `url(data:font/ttf;base64,${data})`);
            jobs.push(ff.load().then((f) => document.fonts.add(f)));
        }
    }
    await Promise.all(jobs);
}
