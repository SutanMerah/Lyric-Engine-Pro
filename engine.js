// 1. Inisialisasi Elemen - Gunakan pengecekan DOMContentLoaded untuk keamanan
document.addEventListener('DOMContentLoaded', () => {
    const audio = document.getElementById('audio-player');
    const lyricsWrapper = document.getElementById('lyrics-wrapper');
    const translationText = document.getElementById('translation-text');
    const progressFill = document.querySelector('.progress-fill');
    const lyricsMask = document.querySelector('.lyrics-mask');
    const currentTimeEl = document.getElementById('current-time');
    const durationTimeEl = document.getElementById('duration-time');
    const playPauseBtn = document.getElementById('play-pause-btn');
const recordBtn = document.querySelector('#record-btn');
const canvas = document.querySelector('#recorder-canvas');

    // Proteksi: Cek apakah canvas ada sebelum ambil context
    if (!canvas) {
        console.error("Canvas tidak ditemukan!");
        return;
    }
    const ctx = canvas.getContext('2d');

    // Pre-load gambar
    const imgBg = new Image(); imgBg.src = 'bg.jpg';
    const imgCover = new Image(); imgCover.src = 'cover.jpg';

    let lirikAsli = [];
    let lirikIndo = [];
    let lastActiveIndex = -1;
    let audioCtx, source, dest;
    let isAudioInitialized = false;

    function initAudio() {
        if (isAudioInitialized) return;
        try {
            audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            source = audioCtx.createMediaElementSource(audio);
            dest = audioCtx.createMediaStreamDestination();
            source.connect(dest);
            source.connect(audioCtx.destination);
            isAudioInitialized = true;
        } catch (e) {
            console.error("AudioContext error:", e);
        }
    }

    // --- FUNGSI PARSER & LOAD ---
    function parseLRC(data) {
        const lines = data.split('\n');
        const result = [];
        const timeReg = /\[(\d+):(\d+\.\d+)\]/;
        lines.forEach(line => {
            const match = timeReg.exec(line);
            if (match) {
                result.push({
                    time: parseInt(match[1]) * 60 + parseFloat(match[2]),
                    text: line.replace(timeReg, '').trim()
                });
            }
        });
        return result;
    }

    async function loadLyrics() {
        try {
            const [resAsli, resIndo] = await Promise.all([
                fetch('lirik_asli.lrc').then(r => r.text()),
                fetch('lirik_indo.lrc').then(r => r.text())
            ]);
            lirikAsli = parseLRC(resAsli);
            lirikIndo = parseLRC(resIndo);
            lyricsWrapper.innerHTML = ''; 
            lirikAsli.forEach((item, index) => {
                const div = document.createElement('div');
                div.className = 'line';
                div.id = `line-${index}`;
                div.innerText = item.text || " ";
                lyricsWrapper.appendChild(div);
            });
        } catch (err) { console.error("Gagal load lirik:", err); }
    }

    // --- SINKRONISASI UI ---
    audio.addEventListener('timeupdate', () => {
        const current = audio.currentTime;
        const duration = audio.duration;
        if (duration) {
            progressFill.style.width = `${(current / duration) * 100}%`;
            durationTimeEl.innerText = formatTime(current === 0 ? duration : duration); 
        }
        currentTimeEl.innerText = formatTime(current);

        let activeIndex = lirikAsli.findIndex((l, i) => 
            current >= l.time && (!lirikAsli[i+1] || current < lirikAsli[i+1].time)
        );

        if (activeIndex !== -1 && activeIndex !== lastActiveIndex) {
            lastActiveIndex = activeIndex;
            const activeLine = document.getElementById(`line-${activeIndex}`);
            if (activeLine) {
                document.querySelectorAll('.line').forEach(el => el.classList.remove('active'));
                activeLine.classList.add('active');
                const centerPosition = (lyricsMask.clientHeight / 2) - activeLine.offsetTop - (activeLine.clientHeight / 2);
                lyricsWrapper.style.transform = `translateY(${centerPosition}px)`;
                const trans = lirikIndo.find(t => Math.abs(t.time - lirikAsli[activeIndex].time) < 0.8);
                translationText.innerText = trans ? trans.text : "";
            }
        }
    });

    // --- KONTROL & RECORDING ---
    playPauseBtn.addEventListener('click', () => {
        initAudio();
        if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
        if (audio.paused) {
            audio.play();
            playPauseBtn.innerHTML = "&#10074;&#10074;";
        } else {
            audio.pause();
            playPauseBtn.innerHTML = "&#9654;";
        }
    });

    recordBtn.addEventListener('click', async () => {
        initAudio();
        if (audioCtx.state === 'suspended') await audioCtx.resume();
        
        recordBtn.innerText = "Recording...";
        recordBtn.disabled = true;

        // Gunakan 60 FPS untuk gerakan smooth lirik
        const videoStream = canvas.captureStream(60);
        const combinedStream = new MediaStream([
            ...videoStream.getVideoTracks(),
            ...dest.stream.getAudioTracks()
        ]);

        const recorder = new MediaRecorder(combinedStream, { 
            mimeType: 'video/webm;codecs=vp9', // VP9 adalah codec kualitas tertinggi di browser
            videoBitsPerSecond: 50000000,      // Naikkan ke 50 Mbps (Sangat Tajam)
            audioBitsPerSecond: 320000         // Audio kualitas studio (320kbps)
        });
        
        // Sisa kode recorder tetap sama...
        const chunks = [];

        recorder.ondataavailable = (e) => chunks.push(e.data);
        recorder.onstop = async () => {
            const blob = new Blob(chunks, { type: 'video/mp4' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'lyric_video.mp4';
            a.click();
            recordBtn.innerText = "Export to MP4";
            recordBtn.disabled = false;
        };

        recorder.start();
        audio.currentTime = 0;
        audio.play();

        function renderLoop() {
            if (audio.ended || audio.paused) {
                if(recorder.state === "recording") recorder.stop();
                return;
            }
            drawFrame(ctx, canvas, imgBg, imgCover, translationText);
            requestAnimationFrame(renderLoop);
        }
        renderLoop();
    });

// Variabel global untuk cache
let cachedBg = null;
let targetY = 0;
let currentY = 0;

// 1. Fungsi Background Murni (Tanpa Blur)
function createCachedBg(canvas, imgBg) {
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = canvas.width;
    tempCanvas.height = canvas.height;
    const tCtx = tempCanvas.getContext('2d');
    
    // Gambar murni bg.jpg tanpa filter apapun
    // Menggunakan aspect fill sederhana agar menutup canvas
    const hRatio = canvas.width / imgBg.width;
    const vRatio = canvas.height / imgBg.height;
    const ratio = Math.max(hRatio, vRatio);
    const centerShiftX = (canvas.width - imgBg.width * ratio) / 2;
    const centerShiftY = (canvas.height - imgBg.height * ratio) / 2;
    
    tCtx.drawImage(imgBg, 0, 0, imgBg.width, imgBg.height, 
                  centerShiftX, centerShiftY, imgBg.width * ratio, imgBg.height * ratio);
    
    return tempCanvas;
}

function drawFrame(ctx, canvas, imgBg, imgCover, translationText) {
    const audio = document.getElementById('audio-player');
    const current = audio.currentTime;
    const duration = audio.duration || 1;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const titleEl = document.querySelector('h1');
    let domTitle = "Judul";
    let domArtist = "Artist";
    if (titleEl) {
        domTitle = titleEl.childNodes[0].textContent.trim();
        domArtist = titleEl.querySelector('small')?.innerText || document.querySelector('.artist-name')?.innerText || "";
    }

    if (!cachedBg && imgBg.complete) {
        cachedBg = createCachedBg(canvas, imgBg);
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (cachedBg) ctx.drawImage(cachedBg, 0, 0);

    const marginLeft = 150;
    const coverSize = 520;
    const coverY = (canvas.height - coverSize) / 2 - 80;
    
    const lyricCenterX = 1350;
    const lyricMaxWidth = 1100;
    const spacing = 180;

    // --- FITUR ANTI-TERANG (Global Shadow untuk Non-Lirik) ---
    ctx.shadowColor = "black";
    ctx.shadowBlur = 4; // Shadow tipis agar teks kontras
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 2;

    // 1. Info Lagu
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "white";
    ctx.font = "bold 55px MuseumClassic";
    ctx.fillText(domTitle, marginLeft, coverY - 80);
    
    const titleWidth = ctx.measureText(domTitle).width;
    ctx.font = "30px MuseumClassic";
    ctx.fillStyle = "rgba(255,255,255,0.8)"; // Opacity dinaikkan sedikit agar lebih kontras
    ctx.fillText(domArtist, marginLeft + titleWidth + 25, coverY - 80);

    // Cover Image (Matikan shadow saat gambar agar tidak ada glow hitam di pinggir cover)
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.save();
    roundRect(ctx, marginLeft, coverY, coverSize, coverSize, 25);
    ctx.clip();
    ctx.drawImage(imgCover, marginLeft, coverY, coverSize, coverSize);
    ctx.restore();

    // Terjemahan (Nyalakan shadow lagi)
    ctx.shadowColor = "black";
    ctx.shadowBlur = 4;
    ctx.fillStyle = "white"; 
    ctx.font = "36px MuseumClassic";
    ctx.textAlign = "left";
    wrapText(ctx, translationText.innerText, marginLeft, coverY + coverSize + 100, coverSize, 50, false);

    // --- 2. LOGIKA LIRIK ---
    const lyricAreaCenterY = canvas.height / 2;
    let activeIndex = lirikAsli.findIndex((l, i) => 
        current >= l.time && (!lirikAsli[i+1] || current < lirikAsli[i+1].time)
    );

    if (activeIndex !== -1) {
        targetY = activeIndex * spacing;
        currentY += (targetY - currentY) * 0.15; 

        ctx.textAlign = "center";
        ctx.textBaseline = "middle"; 
        
        lirikAsli.forEach((item, index) => {
            const yPos = lyricAreaCenterY + (index * spacing - currentY);

            if (yPos > -300 && yPos < canvas.height + 300) {
                const isAktif = (index === activeIndex);
                const distFromCenter = Math.abs(lyricAreaCenterY - yPos);
                
                if (isAktif) {
                    ctx.font = "bold 64px MuseumClassic"; 
                    ctx.fillStyle = "white";
                    ctx.shadowBlur = 20; // Shadow hijau tetap dominan
                    ctx.shadowColor = "rgba(74, 222, 128, 0.9)";
                    ctx.globalAlpha = 1.0;
                } else {
                    ctx.font = "54px MuseumClassic"; 
                    ctx.fillStyle = "white";
                    ctx.shadowBlur = 4; // Tambahkan shadow hitam tipis ke lirik tidak aktif
                    ctx.shadowColor = "black";
                    const opacity = Math.max(0, 0.45 - (distFromCenter / 900));
                    ctx.globalAlpha = opacity;
                }
                
                wrapText(ctx, item.text, lyricCenterX, yPos, lyricMaxWidth, 72, true); 
                
                ctx.globalAlpha = 1.0;
                ctx.shadowBlur = 0;
            }
        });
    }

    // Reset shadow sebelum render UI agar progress bar bersih
    ctx.shadowBlur = 0;
    renderPlayerUI(ctx, canvas, marginLeft, coverSize, current, duration);
}

// Fungsi pembantu agar drawFrame lebih bersih
function renderPlayerUI(ctx, canvas, x, width, current, duration) {
    const y = canvas.height - 120;
    ctx.fillStyle = "rgba(255, 255, 255, 0.2)";
    roundRect(ctx, x, y, width, 10, 5);
    ctx.fill();
    ctx.fillStyle = "white";
    const fillWidth = Math.max(0, Math.min((current / duration) * width, width));
    roundRect(ctx, x, y, fillWidth, 10, 5);
    ctx.fill();
    ctx.font = "24px MuseumClassic";
    ctx.textAlign = "left";
    ctx.fillText(formatTime(current), x, y + 50);
    ctx.textAlign = "right";
    ctx.fillText(formatTime(duration), x + width, y + 50);
}

    function formatTime(seconds) {
        if (isNaN(seconds)) return "00:00";
        const min = Math.floor(seconds / 60);
        const sec = Math.floor(seconds % 60);
        return `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
    }

    function roundRect(ctx, x, y, width, height, radius) {
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.lineTo(x + width - radius, y);
        ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
        ctx.lineTo(x + width, y + height - radius);
        ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
        ctx.lineTo(x + radius, y + height);
        ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
        ctx.lineTo(x, y + radius);
        ctx.quadraticCurveTo(x, y, x + radius, y);
        ctx.closePath();
    }

    /**
 * PERBAIKAN WRAP TEXT
 * @param {boolean} useConsistentLayout - Jika true, menghitung baris berdasarkan font aktif (terbesar) 
 * agar lirik tidak "loncat" saat berganti status.
 */

// --- FUNGSI WRAPTEXT (VERSI REVISI JARAK BARIS) ---
function wrapText(ctx, text, x, y, maxWidth, lineHeight, useLockLayout) {
    if (!text) return;
    const originalFont = ctx.font;
    
    // Gunakan font terbesar untuk kalkulasi layout agar tidak jumping
    if (useLockLayout) {
        ctx.font = "bold 64px MuseumClassic";
    }

    const words = text.split(' ');
    let lines = [];
    let currentLine = '';

    for (let n = 0; n < words.length; n++) {
        let testLine = currentLine + words[n] + ' ';
        if (ctx.measureText(testLine).width > maxWidth && n > 0) {
            lines.push(currentLine.trim());
            currentLine = words[n] + ' ';
        } else {
            currentLine = testLine;
        }
    }
    lines.push(currentLine.trim());

    ctx.font = originalFont;

    // KUNCI PERBAIKAN:
    // Jika hanya 1 baris, y tetap di tengah (yPos).
    // Jika 2 baris atau lebih, blok teks digeser ke atas setengah dari total tinggi baris tambahan.
    // Kita kurangi sedikit offset-nya agar secara optik terlihat benar-benar di tengah.
    const totalLinesHeight = (lines.length - 1) * lineHeight;
    let startY = y - (totalLinesHeight / 2);

    lines.forEach((line, i) => {
        ctx.fillText(line, x, startY + (i * lineHeight));
    });
}

    loadLyrics();
    audio.addEventListener('loadedmetadata', () => { 
        durationTimeEl.innerText = formatTime(audio.duration); 
    });
});