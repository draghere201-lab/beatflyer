// BeatFlyer - Retro Rhythm Combat Logic

const CANVAS_WIDTH = 1024;
const CANVAS_HEIGHT = 580; // HUDを除く

// 4レーンのレイアウト定数 (サイドビュー化)
const LANE_HEIGHT = 100;
const LANE_COUNT = 4;
const LANE_START_Y = (CANVAS_HEIGHT - (LANE_HEIGHT * LANE_COUNT)) / 2 - 30; // 約60
const JUDGMENT_X = CANVAS_WIDTH - 200; // 判定ラインのX座標 (右側)
const NOTE_SPEED = 400; // 1秒間に進むピクセル数

// アセット読み込み (16-bit SFC Style)
const assets = {
    bg: new Image(),
    slime: new Image(),
    magic: new Image(),
    warrior: new Image(),
    fighter: new Image(),
    mage: new Image(),
    cleric: new Image()
};
assets.bg.src = 'assets/bg.png';
assets.slime.src = 'assets/slime.png';
assets.magic.src = 'assets/magic.png';
assets.warrior.src = 'assets/hero_warrior.png';
assets.fighter.src = 'assets/hero_fighter.png';
assets.mage.src = 'assets/hero_mage.png';
assets.cleric.src = 'assets/hero_cleric.png';

// プリセット
const PRESET_SONGS = [
    { id: 'gravity', title: 'Gravity', url: 'gravity.mp3', type: 'preset', bpm: 130 },
    { id: 'boss', title: 'ボスあらわる！', url: 'ボスあらわる！.mp3', type: 'preset', bpm: 140 },
    { id: 'dragon', title: '最果てのドラゴン', url: '最果てのドラゴン.mp3', type: 'preset', bpm: 130 }
];

let audioCtx = null, analyserNode = null, gainNodeBGM = null, gainNodeSFX = null;
let currentSource = null, titleSource = null, audioBufferCache = {};
let customSongs = [];
let bgmVolume = parseFloat(localStorage.getItem('bgmVolume') ?? '0.7');
let sfxVolume = parseFloat(localStorage.getItem('sfxVolume') ?? '0.5');

let gameState = 'MENU';
let gameTime = 0;
let isReady = false;
let currentDifficulty = 'NORMAL';

let currentBPM = 120;

// プレイヤー情報
const player = {
    hp: 100,
    maxHp: 100,
    score: 0,
    combo: 0,
    maxCombo: 0,
    perfects: 0, greats: 0, normals: 0, misses: 0,
    isHit: false, // ダメージ時の点滅フラグ
    hitTimer: 0,
    activeAttack: [0, 0, 0, 0], // 各レーンの攻撃アニメーションタイマー
};

// 敵ノーツ配列 (事前生成)
let enemies = []; // { lane, type: 'slime'|'hold'|'potion', targetTime, duration, judged, holding, startHit }
let particles = [];

let songStartTime = 0, songDuration = 0, currentPlayingBuffer = null;
let canvas = null, ctx = null;

// キーマップの定義
const KEY_MAPS = {
    'KeyD': 0, 'ArrowLeft': 0,
    'KeyF': 1, 'ArrowDown': 1,
    'KeyJ': 2, 'ArrowUp': 2,
    'KeyK': 3, 'ArrowRight': 3
};

let lanePressed = [false, false, false, false];
// 描画用コンボ表示アニメーションタイマー
let comboAnimTimer = 0;

window.addEventListener('DOMContentLoaded', () => {
    canvas = document.getElementById('game-canvas');
    canvas.width = CANVAS_WIDTH; canvas.height = CANVAS_HEIGHT; ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false; // ピクセルアートをくっきり描画
    setupDOMEvents();
    renderSongList();
    requestAnimationFrame(gameLoop);
});

function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        analyserNode = audioCtx.createAnalyser();
        analyserNode.fftSize = 256;
        gainNodeBGM = audioCtx.createGain(); gainNodeBGM.gain.value = bgmVolume;
        gainNodeSFX = audioCtx.createGain(); gainNodeSFX.gain.value = sfxVolume;
        analyserNode.connect(gainNodeBGM); gainNodeBGM.connect(audioCtx.destination);
        gainNodeSFX.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
}

function playSynthSound(type) {
    if (!audioCtx) return;
    try {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain); gain.connect(gainNodeSFX);
        const now = audioCtx.currentTime;

        if (type === 'attack_0') {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(300, now);
            osc.frequency.exponentialRampToValueAtTime(80, now + 0.12);
            gain.gain.setValueAtTime(0.15, now);
            gain.gain.linearRampToValueAtTime(0, now + 0.12);
            osc.start(now); osc.stop(now + 0.12);
        } else if (type === 'attack_1') {
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(150, now);
            osc.frequency.linearRampToValueAtTime(60, now + 0.1);
            gain.gain.setValueAtTime(0.3, now);
            gain.gain.linearRampToValueAtTime(0, now + 0.1);
            osc.start(now); osc.stop(now + 0.1);
        } else if (type === 'attack_2') {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(600, now);
            osc.frequency.setValueAtTime(100, now + 0.04);
            osc.frequency.setValueAtTime(800, now + 0.08);
            gain.gain.setValueAtTime(0.1, now);
            gain.gain.linearRampToValueAtTime(0, now + 0.15);
            osc.start(now); osc.stop(now + 0.15);
        } else if (type === 'attack_3') {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(523.25, now);
            osc.frequency.exponentialRampToValueAtTime(1046.50, now + 0.15);
            gain.gain.setValueAtTime(0.15, now);
            gain.gain.linearRampToValueAtTime(0, now + 0.15);
            osc.start(now); osc.stop(now + 0.15);
        } else if (type === 'hit') {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(80, now);
            osc.frequency.linearRampToValueAtTime(30, now + 0.25);
            gain.gain.setValueAtTime(0.4, now);
            gain.gain.linearRampToValueAtTime(0, now + 0.25);
            osc.start(now); osc.stop(now + 0.25);
        } else if (type === 'click') {
            osc.type = 'square';
            osc.frequency.setValueAtTime(440, now);
            gain.gain.setValueAtTime(0.1, now);
            gain.gain.linearRampToValueAtTime(0, now + 0.05);
            osc.start(now); osc.stop(now + 0.05);
        }
    } catch (e) {}
}

function showJudgmentText(text, type, x, y) {
    const gameScreen = document.getElementById('screen-game');
    const el = document.createElement('div');
    el.className = `judgment-text judgment-${type}`;
    el.textContent = text;
    el.style.left = `${x}px`; el.style.top = `${y}px`;
    gameScreen.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 800);
}

function createExplosion(x, y, color) {
    for (let i = 0; i < 15; i++) {
        particles.push({
            x: x, y: y,
            vx: (Math.random() - 0.5) * 12, vy: (Math.random() - 0.5) * 12,
            life: 1.0, color: color, size: Math.random() * 6 + 3
        });
    }
}

function setupDOMEvents() {
    const volBgmInput = document.getElementById('volume-bgm');
    const valBgmSpan = document.getElementById('val-bgm');
    volBgmInput.value = bgmVolume; valBgmSpan.textContent = Math.round(bgmVolume * 100) + '%';
    volBgmInput.addEventListener('input', (e) => {
        bgmVolume = parseFloat(e.target.value); valBgmSpan.textContent = Math.round(bgmVolume * 100) + '%';
        localStorage.setItem('bgmVolume', bgmVolume); if (gainNodeBGM) gainNodeBGM.gain.value = bgmVolume;
    });

    const volSfxInput = document.getElementById('volume-sfx');
    const valSfxSpan = document.getElementById('val-sfx');
    volSfxInput.value = sfxVolume; valSfxSpan.textContent = Math.round(sfxVolume * 100) + '%';
    volSfxInput.addEventListener('input', (e) => {
        sfxVolume = parseFloat(e.target.value); valSfxSpan.textContent = Math.round(sfxVolume * 100) + '%';
        localStorage.setItem('sfxVolume', sfxVolume); if (gainNodeSFX) gainNodeSFX.gain.value = sfxVolume;
    });

    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    dropZone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => { if (e.target.files.length > 0) handleFileSelect(e.target.files[0]); });
    
    dropZone.addEventListener('dragenter', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
    dropZone.addEventListener('dragleave', (e) => { e.preventDefault(); dropZone.classList.remove('dragover'); });
    dropZone.addEventListener('drop', (e) => {
        e.preventDefault(); dropZone.classList.remove('dragover');
        if (e.dataTransfer.files.length > 0) handleFileSelect(e.dataTransfer.files[0]);
    });

    const gameScreen = document.getElementById('screen-game');
    
    // マウス・タッチ操作用：タップされた位置のレーンを判定
    const handleScreenClick = (clientX, clientY, isDown) => {
        if (gameState !== 'PLAYING') return;
        if (isReady && isDown) {
            isReady = false;
            document.getElementById('ready-overlay').classList.remove('active');
            playGameBGM();
            return;
        }

        const rect = canvas.getBoundingClientRect();
        const clickY = (clientY - rect.top) * (CANVAS_HEIGHT / rect.height);
        
        for (let i = 0; i < LANE_COUNT; i++) {
            const laneY = LANE_START_Y + i * LANE_HEIGHT;
            if (clickY >= laneY && clickY < laneY + LANE_HEIGHT) {
                if (isDown) {
                    if (!lanePressed[i]) {
                        lanePressed[i] = true;
                        handleKeyDown(i);
                    }
                } else {
                    lanePressed[i] = false;
                    handleKeyUp(i);
                }
                break;
            }
        }
    };

    gameScreen.addEventListener('mousedown', (e) => { e.preventDefault(); handleScreenClick(e.clientX, e.clientY, true); });
    gameScreen.addEventListener('mouseup', (e) => { e.preventDefault(); handleScreenClick(e.clientX, e.clientY, false); });
    gameScreen.addEventListener('mouseleave', (e) => { 
        for(let i=0; i<4; i++) { if(lanePressed[i]) { lanePressed[i] = false; handleKeyUp(i); } }
    });
    
    gameScreen.addEventListener('touchstart', (e) => {
        e.preventDefault();
        for (let i = 0; i < e.touches.length; i++) {
            handleScreenClick(e.touches[i].clientX, e.touches[i].clientY, true);
        }
    }, { passive: false });
    
    gameScreen.addEventListener('touchend', (e) => {
        e.preventDefault();
        for(let i=0; i<4; i++) { if(lanePressed[i]) { lanePressed[i] = false; handleKeyUp(i); } }
    }, { passive: false });
    
    gameScreen.addEventListener('contextmenu', e => e.preventDefault());

    // ウィンドウがフォーカスを失った時にキー入力をリセット
    window.addEventListener('blur', () => {
        for(let i=0; i<4; i++) {
            if (lanePressed[i]) {
                lanePressed[i] = false;
                handleKeyUp(i);
            }
        }
    });
    
    // Keydown (Hit & Hold Start)
    window.addEventListener('keydown', (e) => {
        if (e.code === 'Escape' && gameState === 'PLAYING') {
            e.preventDefault(); stopAudio(); gameState = 'MENU'; showScreen('screen-menu'); playTitleBGM(); return;
        }
        if (gameState !== 'PLAYING') return;
        
        if (KEY_MAPS[e.code] !== undefined) {
            e.preventDefault();
            if (e.repeat) return; // キーリピートによる連続発火を防止
            
            if (isReady) {
                isReady = false;
                document.getElementById('ready-overlay').classList.remove('active');
                playGameBGM();
            } else {
                const lane = KEY_MAPS[e.code];
                if (!lanePressed[lane]) {
                    lanePressed[lane] = true;
                    handleKeyDown(lane);
                }
            }
        }
    });

    // Keyup (Hold End)
    window.addEventListener('keyup', (e) => {
        if (KEY_MAPS[e.code] !== undefined) {
            const lane = KEY_MAPS[e.code];
            lanePressed[lane] = false;
            handleKeyUp(lane);
        }
    });

    document.getElementById('btn-retry').addEventListener('click', () => {
        playSynthSound('click'); const activeSong = getSelectedSong(); if (activeSong) startGame(activeSong);
    });
    document.getElementById('btn-menu').addEventListener('click', () => {
        playSynthSound('click'); showScreen('screen-menu'); gameState = 'MENU'; playTitleBGM();
    });
    document.addEventListener('click', () => {
        initAudio(); if (gameState === 'MENU' && !titleSource) playTitleBGM();
    }, { once: true });
}

function renderSongList() {
    const listContainer = document.getElementById('song-list');
    listContainer.innerHTML = '';
    const allSongs = [...PRESET_SONGS, ...customSongs];
    allSongs.forEach((song) => {
        const item = document.createElement('div');
        item.className = `song-item ${song.active ? 'active' : ''}`;
        const info = document.createElement('div'); info.className = 'song-info';
        const title = document.createElement('span'); title.className = 'song-title'; title.textContent = song.title;
        const duration = document.createElement('span'); duration.className = 'song-duration'; duration.textContent = song.durationText || '--:--';
        info.appendChild(title); info.appendChild(duration);
        const badge = document.createElement('span'); badge.className = 'song-type-badge'; badge.textContent = song.type === 'custom' ? 'CUSTOM' : 'PRESET';
        item.appendChild(info); item.appendChild(badge);

        item.addEventListener('click', () => {
            playSynthSound('click');
            allSongs.forEach(s => s.active = false); song.active = true;
            renderSongList(); startGame(song);
        });
        listContainer.appendChild(item);
    });
}

function getSelectedSong() { return [...PRESET_SONGS, ...customSongs].find(s => s.active); }

function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(scr => scr.classList.remove('active'));
    document.getElementById(screenId).classList.add('active');
}

async function loadAudioBuffer(url) {
    if (audioBufferCache[url]) return audioBufferCache[url];
    const response = await fetch(encodeURI(url));
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    audioBufferCache[url] = audioBuffer;
    return audioBuffer;
}

async function detectBPM(buffer) {
    const data = buffer.getChannelData(0);
    const sampleRate = buffer.sampleRate;
    const windowSize = Math.floor(sampleRate * 0.05); // 50ms
    let peaks = [];
    let energies = [];
    for (let i = 0; i < data.length; i += windowSize) {
        let sum = 0;
        for (let j = 0; j < windowSize && (i + j) < data.length; j++) sum += Math.abs(data[i + j]);
        energies.push(sum / windowSize);
    }
    const threshold = 0.02;
    for (let i = 1; i < energies.length - 1; i++) {
        if (energies[i] > energies[i-1] && energies[i] > energies[i+1] && energies[i] > threshold) {
            peaks.push(i * windowSize / sampleRate);
        }
    }
    let intervals = {};
    for (let i = 1; i < peaks.length; i++) {
        for (let j = 1; j <= 5 && i - j >= 0; j++) {
            const interval = peaks[i] - peaks[i - j];
            if (interval > 0.25 && interval < 1.0) {
                const bin = Math.round(interval * 100) / 100;
                intervals[bin] = (intervals[bin] || 0) + 1;
            }
        }
    }
    let maxCount = 0; let bestInterval = 0.5;
    for (let bin in intervals) {
        if (intervals[bin] > maxCount) {
            maxCount = intervals[bin]; bestInterval = parseFloat(bin);
        }
    }
    let bpm = 60 / bestInterval;
    while(bpm < 100) bpm *= 2;
    while(bpm > 200) bpm /= 2;
    return Math.round(bpm);
}

async function handleFileSelect(file) {
    initAudio(); const url = URL.createObjectURL(file);
    try {
        const arrayBuffer = await file.arrayBuffer(); const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        const minutes = Math.floor(audioBuffer.duration / 60); const seconds = Math.floor(audioBuffer.duration % 60).toString().padStart(2, '0');
        const newSong = {
            id: 'custom_' + Date.now(), title: file.name.replace(/\.[^/.]+$/, ""), url: url,
            buffer: audioBuffer, type: 'custom', durationText: `${minutes}:${seconds}`, active: false
        };
        customSongs.push(newSong); renderSongList();
    } catch (e) { alert("音楽ファイルの読み込みに失敗しました。"); }
}

async function playTitleBGM() {
    if (!audioCtx) return; stopAudio();
    try {
        let buffer = audioBufferCache['title.mp3'] || await loadAudioBuffer('title.mp3');
        titleSource = audioCtx.createBufferSource();
        titleSource.buffer = buffer; titleSource.loop = true; titleSource.connect(gainNodeBGM); titleSource.start(0);
    } catch (e) {}
}

function stopAudio() {
    if (titleSource) { try { titleSource.stop(); } catch(e){} titleSource = null; }
    if (currentSource) { try { currentSource.stop(); } catch(e){} currentSource = null; }
}

// 事前譜面生成ロジック
function generateBeatmap(buffer, bpm, difficulty) {
    enemies = [];
    const beatIntervalSeconds = 60 / bpm;
    const data = buffer.getChannelData(0);
    const sampleRate = buffer.sampleRate;
    
    // 16分音符グリッド (0.25拍) で解析
    const gridStepSeconds = beatIntervalSeconds / 4;
    const totalGrids = Math.floor(buffer.duration / gridStepSeconds);
    const windowSize = Math.floor(sampleRate * gridStepSeconds);

    let energyArr = [];
    for (let i = 0; i < totalGrids; i++) {
        let startIdx = i * windowSize;
        let sum = 0;
        for (let j = 0; j < windowSize && (startIdx + j) < data.length; j++) {
            sum += Math.abs(data[startIdx + j]);
        }
        energyArr.push(sum / windowSize);
    }

    let sortedEnergy = [...energyArr].sort((a, b) => a - b);
    let energyThresholdHigh = sortedEnergy[Math.floor(sortedEnergy.length * 0.8)]; // 上位20%をサビと判定
    let energyThresholdMid = sortedEnergy[Math.floor(sortedEnergy.length * 0.5)];

    let lastHoldEndGrid = [-1, -1, -1, -1];

    for (let i = 16; i < totalGrids; i++) {
        let e = energyArr[i];
        let targetTime = i * gridStepSeconds;
        let isDownbeat = (i % 4 === 0);
        let isOffbeat = (i % 2 === 0 && !isDownbeat);

        let spawnProb = 0;
        if (difficulty === 'EASY') {
            if (e >= energyThresholdHigh) spawnProb = isDownbeat ? 0.4 : 0;
            else if (e >= energyThresholdMid) spawnProb = isDownbeat ? 0.2 : 0;
            else spawnProb = isDownbeat && (i % 8 === 0) ? 0.1 : 0;
        } else if (difficulty === 'HARD') {
            if (e >= energyThresholdHigh) spawnProb = isDownbeat ? 0.9 : (isOffbeat ? 0.8 : 0.5);
            else if (e >= energyThresholdMid) spawnProb = isDownbeat ? 0.8 : (isOffbeat ? 0.4 : 0.1);
            else spawnProb = isDownbeat ? 0.5 : 0;
        } else {
            // NORMAL
            if (e >= energyThresholdHigh) spawnProb = isDownbeat ? 0.7 : (isOffbeat ? 0.5 : 0.2);
            else if (e >= energyThresholdMid) spawnProb = isDownbeat ? 0.5 : (isOffbeat ? 0.1 : 0);
            else spawnProb = isDownbeat ? 0.2 : 0;
        }

        if (Math.random() < spawnProb) {
            let lane = Math.floor(Math.random() * 4);
            // ホールドノーツの重なりを回避
            if (i < lastHoldEndGrid[lane]) continue;

            // 長押し生成確率 (EASYは低め、HARDは高め)
            let holdProb = difficulty === 'EASY' ? 0.05 : (difficulty === 'HARD' ? 0.3 : 0.15);
            let isHold = (e >= energyThresholdHigh && Math.random() < holdProb);

            if (isHold) {
                // ホールドの長さ: 8グリッド〜16グリッド (2拍〜4拍)
                let durationGrids = Math.floor(Math.random() * 9) + 8;
                let duration = durationGrids * gridStepSeconds;
                enemies.push({ lane, type: 'hold', targetTime, duration, judged: false, holding: false, startHit: false });
                lastHoldEndGrid[lane] = i + durationGrids;
            } else {
                // 同時押し (EASYは無し、HARDはサビ以外でも出るかも)
                let multiProb = difficulty === 'EASY' ? 0 : (difficulty === 'HARD' ? 0.5 : 0.2);
                if (e >= energyThresholdHigh && isDownbeat && Math.random() < multiProb) {
                    let lane2 = Math.floor(Math.random() * 4);
                    while(lane2 === lane || i < lastHoldEndGrid[lane2]) lane2 = Math.floor(Math.random() * 4);
                    enemies.push({ lane: lane2, type: 'slime', targetTime, duration: 0, judged: false });
                }
                enemies.push({ lane, type: 'slime', targetTime, duration: 0, judged: false });
            }
        }
    }
    console.log(`Generated ${enemies.length} notes on ${difficulty} difficulty.`);
}

async function startGame(song) {
    initAudio(); stopAudio();
    
    // 難易度の取得
    const diffEl = document.querySelector('input[name="difficulty"]:checked');
    currentDifficulty = diffEl ? diffEl.value : 'NORMAL';

    gameState = 'PLAYING'; isReady = true;
    showScreen('screen-game'); document.getElementById('ready-overlay').classList.add('active');
    document.getElementById('hud-song-title').textContent = `${song.title} [${currentDifficulty}]`;

    player.hp = 100;
    player.score = 0; player.combo = 0; player.maxCombo = 0;
    player.perfects = 0; player.greats = 0; player.normals = 0; player.misses = 0;
    player.isHit = false; player.hitTimer = 0;
    player.activeAttack = [0, 0, 0, 0];
    lanePressed = [false, false, false, false];
    gameTime = 0;
    comboAnimTimer = 0;
    particles = [];

    updateHPBar();

    try {
        currentPlayingBuffer = song.buffer ? song.buffer : await loadAudioBuffer(song.url);
        songDuration = currentPlayingBuffer.duration;
        
        if (song.bpm) {
            currentBPM = song.bpm;
        } else {
            currentBPM = await detectBPM(currentPlayingBuffer);
            song.bpm = currentBPM;
        }
        
        // 全ノーツ事前生成！
        generateBeatmap(currentPlayingBuffer, currentBPM, currentDifficulty);
        
    } catch (e) {
        alert("楽曲データの読み込みに失敗しました。"); showScreen('screen-menu'); gameState = 'MENU'; playTitleBGM();
    }
}

function playGameBGM() {
    if (!currentPlayingBuffer) return;
    currentSource = audioCtx.createBufferSource(); currentSource.buffer = currentPlayingBuffer;
    currentSource.connect(gainNodeBGM); // BGM用のGainNodeに接続（ここが抜けていました）
    songStartTime = audioCtx.currentTime; currentSource.start(0);
    currentSource.onended = () => { if (gameState === 'PLAYING') endGame(true); };
}

function updateHPBar() {
    const bar = document.getElementById('hud-hp-bar');
    const txt = document.getElementById('hud-hp-text');
    if (bar && txt) {
        const hpPercent = Math.max(0, Math.min(100, player.hp));
        bar.style.width = hpPercent + '%';
        txt.textContent = `${Math.round(player.hp)}/100`;
        if (hpPercent < 30) bar.classList.add('low');
        else bar.classList.remove('low');
    }
}

// キー押下時（ヒット＆ホールド開始判定）
function handleKeyDown(lane) {
    if (gameState !== 'PLAYING' || isReady) return;
    player.activeAttack[lane] = 10;
    playSynthSound(`attack_${lane}`);

    const currentPlayedSeconds = audioCtx.currentTime - songStartTime;
    const hitY = LANE_START_Y + lane * LANE_HEIGHT + LANE_HEIGHT / 2;
    const hitX = JUDGMENT_X;

    let targetEnemy = null;
    let minDiff = Infinity;
    
    // まだ判定されていないノーツを探す
    for (let i = 0; i < enemies.length; i++) {
        const enemy = enemies[i];
        if (enemy.lane === lane && !enemy.judged) {
            // ホールド中でまだ終わっていないものはスキップ（別処理）
            if (enemy.holding) continue; 
            const diff = Math.abs(currentPlayedSeconds - enemy.targetTime);
            if (diff < minDiff && currentPlayedSeconds < enemy.targetTime + enemy.duration + 0.2) {
                minDiff = diff;
                targetEnemy = enemy;
            }
        }
    }

    // 難易度に応じた判定しきい値
    let hitThreshold = 0.18; // NORMAL
    if (currentDifficulty === 'EASY') hitThreshold = 0.25;
    if (currentDifficulty === 'HARD') hitThreshold = 0.12;

    if (targetEnemy && minDiff <= hitThreshold) {
        if (targetEnemy.type === 'hold') {
            targetEnemy.startHit = true;
            targetEnemy.holding = true; // ホールド状態にする（まだjudgedにはしない）
            judgeHit(minDiff, hitX, hitY); // 始点ヒット
        } else {
            targetEnemy.judged = true; // 単発ノーツは即判定終了
            judgeHit(minDiff, hitX, hitY);
        }
    } else {
        // 空振り
        handleMiss(lane, hitY); // エフェクトの位置にYを渡す
    }
}

// キー離上時（ホールド終了判定）
function handleKeyUp(lane) {
    if (gameState !== 'PLAYING' || isReady) return;
    const currentPlayedSeconds = audioCtx.currentTime - songStartTime;
    const hitY = LANE_START_Y + lane * LANE_HEIGHT + LANE_HEIGHT / 2;
    const hitX = JUDGMENT_X;

    // 現在このレーンで holding 中のホールドノーツを探す
    for (let i = 0; i < enemies.length; i++) {
        const enemy = enemies[i];
        if (enemy.lane === lane && enemy.holding && !enemy.judged) {
            enemy.holding = false;
            enemy.judged = true; // 判定終了

            const endTime = enemy.targetTime + enemy.duration;
            const diff = Math.abs(currentPlayedSeconds - endTime);

            if (diff <= 0.2) {
                // 良いタイミングで離せた
                judgeHit(diff, hitX, hitY); 
                showJudgmentText("RELEASE!", "perfect", hitX - 60, hitY - 20);
            } else {
                // 早く離しすぎた（ミス扱い）
                handleMiss(lane, hitY);
                showJudgmentText("POOR", "miss", hitX - 60, hitY - 20);
            }
        }
    }
}

function judgeHit(diff, x, y) {
    let judgmentText = "NORMAL";
    let judgmentType = "normal";
    let scoreAdd = 100;

    if (diff <= 0.05) {
        judgmentText = "PERFECT"; judgmentType = "perfect";
        player.perfects++; scoreAdd = 500; player.combo += 2;
        createExplosion(x, y - 20, '#f5d13f');
    } else if (diff <= 0.10) {
        judgmentText = "GREAT"; judgmentType = "great";
        player.greats++; scoreAdd = 250; player.combo++;
        createExplosion(x, y - 20, '#8bac0f');
    } else {
        player.normals++; scoreAdd = 100; player.combo++;
        createExplosion(x, y - 20, '#fcfcfc');
    }

    player.score += scoreAdd * (1 + player.combo * 0.05);
    comboAnimTimer = 10; // コンボ表示アニメーション開始
    showJudgmentText(judgmentText, judgmentType, x - 40, y - 20);
}

function handleMiss(lane, yPos) {
    player.combo = 0;
    player.hp = Math.max(0, player.hp - 10);
    player.misses++;
    updateHPBar();
    showJudgmentText("MISS", "miss", JUDGMENT_X - 40, yPos - 20);
    playSynthSound('hit');
    player.isHit = true;
    player.hitTimer = 15;
    if (player.hp <= 0) endGame(false);
}

function endGame(isClear) {
    gameState = 'RESULT'; stopAudio();
    if (isClear) {
        playSynthSound('clear');
        document.getElementById('result-title').textContent = "STAGE CLEAR!";
        document.getElementById('result-title').style.color = "var(--retro-yellow)";
    } else {
        playSynthSound('gameover');
        document.getElementById('result-title').textContent = "GAME OVER";
        document.getElementById('result-title').style.color = "var(--retro-red)";
    }
    const song = getSelectedSong();
    document.getElementById('res-song').textContent = song ? song.title : '---';
    document.getElementById('res-score').textContent = Math.floor(player.score);
    document.getElementById('res-combo').textContent = player.maxCombo;
    document.getElementById('res-perfect').textContent = player.perfects;
    document.getElementById('res-great').textContent = player.greats;
    document.getElementById('res-normal').textContent = player.normals;
    
    const played = audioCtx.currentTime - songStartTime;
    const pct = songDuration > 0 ? Math.min(100, (played / songDuration) * 100) : 0;
    document.getElementById('res-progress').textContent = Math.floor(pct) + '%';
    showScreen('screen-result');
}

function gameLoop() {
    update(); draw(); requestAnimationFrame(gameLoop);
}

function update() {
    if (gameState !== 'PLAYING') return;
    if (isReady) return;
    gameTime++;

    for (let i = 0; i < 4; i++) {
        if (player.activeAttack[i] > 0) player.activeAttack[i]--;
    }

    if (player.isHit) {
        player.hitTimer--;
        if (player.hitTimer <= 0) player.isHit = false;
    }
    if (comboAnimTimer > 0) comboAnimTimer--;

    const playedSeconds = audioCtx.currentTime - songStartTime;

    for (let i = 0; i < enemies.length; i++) {
        const enemy = enemies[i];
        
        // x座標の計算 (横スクロール)
        const timeDiff = enemy.targetTime - playedSeconds;
        enemy.x = JUDGMENT_X - timeDiff * NOTE_SPEED;

        // 難易度に応じた見逃し（スルー）しきい値
        let missThreshold = -0.18;
        if (currentDifficulty === 'EASY') missThreshold = -0.25;
        if (currentDifficulty === 'HARD') missThreshold = -0.12;

        // スルーによるミス判定 (ホールドでない単発ノーツ、またはホールド始点スルー)
        if (!enemy.judged && !enemy.holding && timeDiff < missThreshold) {
            enemy.judged = true;
            const hitY = LANE_START_Y + enemy.lane * LANE_HEIGHT + LANE_HEIGHT / 2;
            handleMiss(enemy.lane, hitY);
        }

        // ホールド継続中の処理
        if (enemy.holding && !enemy.judged) {
            // スコア徐々に加算
            if (gameTime % 5 === 0) player.score += 10;
            
            // 終点を超えた場合、自動でMISSにして切る (本来はキーを離してクリア)
            const endDiff = (enemy.targetTime + enemy.duration) - playedSeconds;
            if (endDiff < -0.2) {
                enemy.holding = false;
                enemy.judged = true;
                const hitY = LANE_START_Y + enemy.lane * LANE_HEIGHT + LANE_HEIGHT / 2;
                handleMiss(enemy.lane, hitY);
            }
        }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]; p.x += p.vx; p.y += p.vy; p.life -= 0.04;
        if (p.life <= 0) particles.splice(i, 1);
    }

    document.getElementById('hud-score').textContent = Math.floor(player.score).toString().padStart(6, '0');
    if (player.combo > player.maxCombo) player.maxCombo = player.combo;

    if (audioCtx && songDuration > 0) {
        const played = audioCtx.currentTime - songStartTime;
        const pct = Math.min(100, (played / songDuration) * 100);
        document.getElementById('hud-progress-bar').style.width = pct + '%';
        document.getElementById('hud-progress-text').textContent = Math.floor(pct) + '%';
    }
}

function draw() {
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    
    // 背景描画（SFC風スクロール）
    if (assets.bg.complete && assets.bg.naturalWidth > 0) {
        const bgWidth = assets.bg.width;
        const scrollOffset = -(gameTime * 0.5) % bgWidth;
        ctx.drawImage(assets.bg, scrollOffset, 0, bgWidth, CANVAS_HEIGHT);
        ctx.drawImage(assets.bg, scrollOffset + bgWidth, 0, bgWidth, CANVAS_HEIGHT);
    } else {
        ctx.fillStyle = '#111116'; ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }
    
    if (gameState === 'PLAYING') {
        drawLanes();
        drawEnemies();
        drawPlayers();
        drawParticles();
        drawCombo();
        
        if (player.isHit) {
            ctx.fillStyle = `rgba(229, 37, 33, ${0.2 * (player.hitTimer / 15)})`;
            ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        }
    }
}

// コンボ数の画面中央描画
function drawCombo() {
    if (player.combo > 4) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = 'bold 64px "Press Start 2P", sans-serif';
        const alpha = Math.min(1, 0.4 + (comboAnimTimer / 10) * 0.6); // 叩いた直後に明るくなる
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        
        // スケールアニメーション
        const scale = 1 + (comboAnimTimer / 10) * 0.2;
        const cx = CANVAS_WIDTH / 2;
        const cy = CANVAS_HEIGHT / 2 - 50;
        
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        
        // 影
        ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
        ctx.shadowBlur = 10;
        ctx.shadowOffsetX = 4;
        ctx.shadowOffsetY = 4;
        
        ctx.fillText(`${player.combo} COMBO`, 0, 0);
        ctx.restore();
    }
}

function drawLanes() {
    for (let i = 0; i < LANE_COUNT; i++) {
        const y = LANE_START_Y + i * LANE_HEIGHT;
        
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)'; // レーン背景色
        ctx.fillRect(0, y + 2, CANVAS_WIDTH, LANE_HEIGHT - 4);
        
        // キー押下時のレーン発光
        if (lanePressed[i]) {
            const grad = ctx.createLinearGradient(JUDGMENT_X, 0, 0, 0); // 右から左へグラデーション
            grad.addColorStop(0, 'rgba(255, 255, 255, 0.3)');
            grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, y + 2, JUDGMENT_X, LANE_HEIGHT - 4);
        }
    }

    // 判定ライン (縦線)
    ctx.fillStyle = '#fff';
    ctx.fillRect(JUDGMENT_X - 2, LANE_START_Y, 4, LANE_HEIGHT * LANE_COUNT);

    // キーガイドとタップボタン
    const KEYS = ['D', 'F', 'J', 'K'];
    for (let i = 0; i < LANE_COUNT; i++) {
        const y = LANE_START_Y + i * LANE_HEIGHT + LANE_HEIGHT / 2;
        ctx.fillStyle = lanePressed[i] ? '#aaa' : '#fff';
        ctx.beginPath();
        ctx.arc(JUDGMENT_X, y, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#555';
        ctx.stroke();

        ctx.fillStyle = '#000';
        ctx.font = 'bold 20px "Press Start 2P", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(KEYS[i], JUDGMENT_X, y + 8);
    }
}

function drawEnemies() {
    const playedSeconds = audioCtx.currentTime - songStartTime;

    for (let i = 0; i < enemies.length; i++) {
        const enemy = enemies[i];
        if (enemy.judged) continue; // 終了したノーツは描画しない

        const y = LANE_START_Y + enemy.lane * LANE_HEIGHT + LANE_HEIGHT / 2;
        
        // ホールドノーツ描画
        if (enemy.type === 'hold') {
            const endX = JUDGMENT_X - ((enemy.targetTime + enemy.duration) - playedSeconds) * NOTE_SPEED;
            let startX = enemy.x;

            // 押しっぱなし中は、ビームの始点を判定ラインに固定する
            if (enemy.holding) {
                startX = JUDGMENT_X; 
            }

            // 横幅
            let w = startX - endX;
            if (w < 0) w = 0;

            if (assets.magic.complete && assets.magic.naturalWidth > 0) {
                // 魔法ビームの描画（横に引き延ばす）
                const imgW = assets.magic.width;
                const imgH = assets.magic.height;
                const drawH = 80;
                
                ctx.save();
                ctx.globalCompositeOperation = 'screen'; // 光る表現
                ctx.drawImage(assets.magic, 0, 0, imgW, imgH, endX, y - drawH/2, w, drawH);
                ctx.restore();
            } else {
                // フォールバック描画
                ctx.fillStyle = enemy.holding ? 'rgba(0, 200, 255, 0.8)' : 'rgba(100, 100, 255, 0.6)';
                ctx.fillRect(endX, y - 30, w, 60);
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 4;
                ctx.strokeRect(endX, y - 30, w, 60);
            }
        } 
        // 単発スライムノーツ描画
        else if (enemy.type === 'slime') {
            if (assets.slime.complete && assets.slime.naturalWidth > 0) {
                const imgW = 80;
                const imgH = 80;
                ctx.save();
                ctx.globalCompositeOperation = 'screen'; // 黒背景を透過
                ctx.drawImage(assets.slime, enemy.x - imgW/2, y - imgH/2, imgW, imgH);
                ctx.restore();
            } else {
                ctx.fillStyle = '#4a90e2';
                ctx.beginPath();
                ctx.arc(enemy.x, y, 25, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }
}

function drawPlayers() {
    const heroAssets = [assets.warrior, assets.fighter, assets.mage, assets.cleric];
    const colors = ['#e24a4a', '#e2a04a', '#a04ae2', '#f0f0f0']; // 戦闘エフェクトの色
    
    // FF風UI（背景よりも手前、キャラよりも奥）
    // 画面下部のコマンドウィンドウ風
    const uiY = LANE_START_Y + LANE_HEIGHT * LANE_COUNT + 10;
    const uiHeight = CANVAS_HEIGHT - uiY - 10;
    
    ctx.fillStyle = '#0000aa'; // 初期FF特有の青
    ctx.fillRect(20, uiY, CANVAS_WIDTH - 40, uiHeight);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.strokeRect(20, uiY, CANVAS_WIDTH - 40, uiHeight);
    ctx.strokeRect(24, uiY + 4, CANVAS_WIDTH - 48, uiHeight - 8); // 二重枠
    
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.font = '20px "Press Start 2P", sans-serif';
    ctx.fillText("SCORE: " + Math.floor(player.score).toString().padStart(6, '0'), 50, uiY + 45);
    ctx.fillText("COMBO: " + player.combo, 50, uiY + 80);
    ctx.fillText("HP   : " + Math.round(player.hp) + "/100", 350, uiY + 45);

    for (let i = 0; i < LANE_COUNT; i++) {
        let x = JUDGMENT_X + 80; // プレイヤーキャラの位置（判定ラインの少し右）
        const y = LANE_START_Y + i * LANE_HEIGHT + LANE_HEIGHT / 2;

        // アニメーションによる左への揺れ（敵へ向かってジャンプ）
        if (player.activeAttack[i] > 0) {
            const frame = player.activeAttack[i]; // 10 -> 0
            x -= (10 - Math.abs(frame - 5) * 2) * 2; // 左へ跳ねる
        }

        const heroImg = heroAssets[i];
        
        if (heroImg && heroImg.complete && heroImg.naturalWidth > 0) {
            const imgW = 90;
            const imgH = 90;
            const transImg = getTransparentImage(heroImg);
            ctx.save();
            // globalCompositeOperation = 'screen' はもう不要
            ctx.drawImage(transImg, x - imgW/2, y - imgH/2, imgW, imgH);
            ctx.restore();
        } else {
            // フォールバック
            ctx.fillStyle = colors[i];
            ctx.fillRect(x - 20, y - 20, 40, 40);
            ctx.fillStyle = '#222';
            ctx.fillRect(x - 10, y - 10, 8, 8); // 目
            ctx.fillRect(x + 10, y - 10, 8, 8);
        }

        // 攻撃アニメーション (剣の斬撃や魔法のエフェクト)
        if (player.activeAttack[i] > 0) {
            const frame = player.activeAttack[i];
            ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
            ctx.beginPath();
            ctx.moveTo(JUDGMENT_X + 20 + (10 - frame) * 5, y);
            ctx.lineTo(x, y - 15);
            ctx.lineTo(x, y + 15);
            ctx.fill();
        }
    }
}

// 透過キャッシュ
const processedImages = {};

// クロマキー処理：画像の左上(0,0)の色を透明にしたCanvasを返す
function getTransparentImage(img) {
    if (processedImages[img.src]) return processedImages[img.src];
    
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = img.naturalWidth;
    tempCanvas.height = img.naturalHeight;
    const tCtx = tempCanvas.getContext('2d');
    tCtx.drawImage(img, 0, 0);
    
    const imgData = tCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
    const data = imgData.data;
    
    // 左上のピクセルを背景色として取得
    const bgR = data[0], bgG = data[1], bgB = data[2];
    const threshold = 30; // 許容誤差
    
    for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i+1], b = data[i+2];
        if (Math.abs(r - bgR) < threshold && 
            Math.abs(g - bgG) < threshold && 
            Math.abs(b - bgB) < threshold) {
            data[i+3] = 0; // 透明にする
        }
    }
    tCtx.putImageData(imgData, 0, 0);
    
    processedImages[img.src] = tempCanvas;
    return tempCanvas;
}

function drawParticles() {
    for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.life;
        ctx.fillRect(p.x, p.y, p.size, p.size);
        ctx.globalAlpha = 1.0;
    }
}
