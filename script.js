document.addEventListener("DOMContentLoaded", () => {
  // LOADING SCREEN
  const loadingOverlay = document.getElementById("loadingOverlay");

  function hideLoading() {
    loadingOverlay.classList.add("fade-out");
    setTimeout(() => {
      loadingOverlay.style.display = "none";
    }, 600);
  }

  // Wait for all critical assets
  const img = document.querySelector(".slide");
  const promises = [];

  if (img && !img.complete) {
    promises.push(new Promise(resolve => {
      img.addEventListener("load", resolve);
      img.addEventListener("error", resolve); // Don't block on error
    }));
  }

  // Also wait for fonts
  if (document.fonts && document.fonts.ready) {
    promises.push(document.fonts.ready);
  }

  // Min 800ms loading so it doesn't flash
  promises.push(new Promise(resolve => setTimeout(resolve, 800)));

  Promise.all(promises).then(hideLoading);

  // ELEMENTS
  const audio = document.getElementById("voiceNote");
  const crankHandle = document.getElementById("crankHandle");
  const crankBase = document.getElementById("crankBase");
  const subtitleBox = document.getElementById("subtitleBox");
  const timerDisplay = document.getElementById("timerDisplay");
  const idleMessage = document.getElementById("idleMessage");
  const canvas = document.getElementById("waveformCanvas");
  const ctx = canvas.getContext("2d");

  const listenMode = document.getElementById("listenMode");
  const recordMode = document.getElementById("recordMode");
  const passwordOverlay = document.getElementById("passwordOverlay");
  const passwordInput = document.getElementById("passwordInput");
  const passwordSubmit = document.getElementById("passwordSubmit");

  const recordBtn = document.getElementById("recordBtn");
  const recordTimer = document.getElementById("recordTimer");
  const previewControls = document.getElementById("previewControls");
  const saveBtn = document.getElementById("saveBtn");
  const resetBtn = document.getElementById("resetBtn");

  let audioContext, analyser, source, dataArray;
  let isDragging = false;
  let currentPos = 0; // 0 to 1
  let rotationVelocity = 0;
  let lastUpdateTime = 0;
  let lastPos = 0;

  let mediaRecorder;
  let audioChunks = [];
  let startAngle = 0;
  let currentRotation = 0; // Fixed: added missing variable

  // ROUTING & AUTH
  function checkRoute() {
    const hash = window.location.hash;
    if (hash === "#record") {
      passwordOverlay.classList.remove("hidden");
      listenMode.classList.add("hidden");
      recordMode.classList.add("hidden");
    } else {
      passwordOverlay.classList.add("hidden");
      listenMode.classList.remove("hidden");
      recordMode.classList.add("hidden");
      loadVoicenote();
    }
  }

  passwordSubmit.addEventListener("click", () => {
    if (passwordInput.value === "jwfathoni") {
      passwordOverlay.classList.add("hidden");
      recordMode.classList.remove("hidden");
    } else {
      alert("Password salah :(");
      passwordInput.value = "";
    }
  });

  window.addEventListener("hashchange", checkRoute);
  checkRoute();

  // AUDIO CORE (Harmonious)
  function setupAudio() {
    if (audioContext) return;
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    source = audioContext.createMediaElementSource(audio);

    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    const bufferLength = analyser.frequencyBinCount;
    dataArray = new Uint8Array(bufferLength);

    // Radio Filter (Bandpass approach + High/Low shelf)
    const lowPass = audioContext.createBiquadFilter();
    lowPass.type = 'lowpass';
    lowPass.frequency.setTargetAtTime(3500, audioContext.currentTime, 0.1);

    const highPass = audioContext.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.setTargetAtTime(400, audioContext.currentTime, 0.1);

    // Saturation (Gritty radio character)
    const saturation = audioContext.createWaveShaper();
    saturation.curve = makeDistortionCurve(15); // Increased for character

    source.connect(highPass);
    highPass.connect(lowPass);
    lowPass.connect(saturation);
    saturation.connect(analyser);
    analyser.connect(audioContext.destination);

    drawWaveform();
  }

  function makeDistortionCurve(amount) {
    const k = amount, n_samples = 44100, curve = new Float32Array(n_samples);
    for (let i = 0; i < n_samples; ++i) {
      const x = i * 2 / n_samples - 1;
      curve[i] = (3 + k) * x * 20 * (Math.PI / 180) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  function drawWaveform() {
    requestAnimationFrame(drawWaveform);
    analyser.getByteFrequencyData(dataArray);

    canvas.width = canvas.offsetWidth * devicePixelRatio;
    canvas.height = canvas.offsetHeight * devicePixelRatio;
    ctx.scale(devicePixelRatio, devicePixelRatio);

    const width = canvas.offsetWidth;
    const height = canvas.offsetHeight;
    ctx.clearRect(0, 0, width, height);

    const totalBars = 35;
    const gap = 2;
    const barWidth = (width / totalBars) - gap;

    for (let i = 0; i < totalBars; i++) {
      const dataIndex = Math.floor(i * (dataArray.length / 2 / totalBars));
      const val = dataArray[dataIndex] / 255;

      const numHearts = Math.max(1, Math.round(val * 10));
      const heartSize = barWidth * 1.2;

      ctx.font = `bold ${heartSize}px serif`;
      ctx.textAlign = "center";
      // More vibrant brown/amber
      ctx.fillStyle = `rgba(139, 94, 60, ${0.4 + val * 0.6})`;

      for (let j = 0; j < numHearts; j++) {
        const yPos = height - (j * (heartSize + 1)) - 2;
        ctx.fillText("❤", (i * (barWidth + gap)) + (barWidth / 2), yPos);
      }
    }
  }

  // INTERACTION (Rotary Music Box Crank)
  function getAngle(x, y) {
    const rect = crankBase.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    return Math.atan2(y - centerY, x - centerX);
  }

  function onStart(e) {
    if (listenMode.classList.contains("hidden")) return;
    isDragging = true;
    setupAudio();
    if (audioContext.state === 'suspended') audioContext.resume();

    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    startAngle = getAngle(clientX, clientY) - currentRotation;
    lastUpdateTime = performance.now();
  }

  function onMove(e) {
    if (!isDragging) return;
    const now = performance.now();
    const dt = (now - lastUpdateTime) / 1000;

    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;

    const angle = getAngle(clientX, clientY);
    const nextRotation = angle - startAngle;
    const diff = nextRotation - currentRotation;

    currentRotation = nextRotation;
    crankHandle.style.transform = `rotate(${currentRotation}rad)`;

    if (dt > 0) {
      rotationVelocity = Math.abs(diff / dt);

      // Continuous clockwise or counter-clockwise winding (Music Box logic)
      if (rotationVelocity > 0.1) { // Lowered threshold for better responsiveness
        audio.play();
        idleMessage.classList.remove("show");
        // Subtle volume/pitch character based on speed
        if (source) {
          const playbackRate = 0.95 + Math.min(0.1, rotationVelocity / 50);
          audio.playbackRate = playbackRate;
        }
      } else {
        audio.pause();
        idleMessage.classList.add("show");
      }
    }

    lastUpdateTime = now;
    updateListenMeta();
  }

  function onEnd() {
    isDragging = false;
    audio.pause();
    audio.playbackRate = 1.0;
    idleMessage.classList.add("show");
  }

  function formatTime(t) {
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  }

  function updateListenMeta() {
    const current = audio.currentTime || 0;
    const total = audio.duration || 1; // Avoid 0
    timerDisplay.textContent = `${formatTime(current)} / ${formatTime(total)}`;

    // PHOTO SLIDING (Sync with current time)
    const slidingContainer = document.getElementById("slidingContainer");
    if (slidingContainer) {
      const progress = current / total;
      // Image starts at the right (at the slit) and moves left
      // 100% means the left edge of the image is at the right edge of the area
      // -150% ensures it moves completely past the left edge
      const moveAmount = 100 - (progress * 250);
      slidingContainer.style.transform = `translateX(${moveAmount}%)`;
    }

    const sub = (typeof subtitles !== 'undefined' ? subtitles : []).find(s => current >= s.start && current < s.end);
    subtitleBox.textContent = sub ? sub.text : "...";
  }

  // RECORDING (Fixed & Improved)
  let recordInterval;
  let seconds = 0;

  recordBtn.addEventListener("click", async () => {
    if (!mediaRecorder || mediaRecorder.state === "inactive") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
        audioChunks = [];
        mediaRecorder.ondataavailable = e => {
          if (e.data.size > 0) audioChunks.push(e.data);
        };
        mediaRecorder.onstop = () => {
          const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
          const reader = new FileReader();
          reader.readAsDataURL(audioBlob);
          reader.onloadend = () => {
            const base64Data = reader.result;
            try {
              localStorage.setItem("romantic_voicenote", base64Data);
              alert("Pesan cinta tersimpan! ❤️");
              window.location.hash = "";
              location.reload();
            } catch (e) {
              alert("Gagal menyimpan: Memori penuh.");
            }
          };
        };

        mediaRecorder.start();
        recordBtn.parentElement.classList.add("status-recording");
        recordStatus.textContent = "Sedang merekam... Tap tombol lagi untuk stop";

        // Start Timer
        seconds = 0;
        recordTimer.textContent = "0:00";
        recordInterval = setInterval(() => {
          seconds++;
          recordTimer.textContent = formatTime(seconds);
        }, 1000);

      } catch (err) {
        alert("Gagal mengakses mic. Berikan izin di browser ya.");
      }
    } else {
      mediaRecorder.stop();
      recordBtn.parentElement.classList.remove("status-recording");
      recordStatus.textContent = "Rekaman selesai.";
      clearInterval(recordInterval);
    }
  });

  function loadVoicenote() {
    const saved = localStorage.getItem("romantic_voicenote");
    audio.src = saved || "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3";
    audio.load();
  }

  crankBase.addEventListener('mousedown', onStart);
  crankBase.addEventListener('touchstart', onStart, { passive: true });
  window.addEventListener('mousemove', onMove);
  window.addEventListener('touchmove', onMove, { passive: true });
  window.addEventListener('mouseup', onEnd);
  window.addEventListener('touchend', onEnd);

  audio.addEventListener('timeupdate', updateListenMeta);
  audio.addEventListener('loadedmetadata', updateListenMeta);
});
