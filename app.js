/**
 * Norwegian Singles Pacer App Logic v3.3
 * Modules: A (VDOT), B (Persistence), C (Weather), D (Correction), E (UI)
 */

// --- CONFIG & STATE ---
// --- CONFIG & STATE ---
const STATE = {
    distance: 10000,
    time: 2400, // 40 mins
    vdot: 0,
    paces: {},
    weather: {
        temp: null, hum: null, feels_like: null, wind: null, clouds: null, visibility: null,
        valid: false, location: ''
    },
    apikeys: {
        weather: localStorage.getItem('swiftpace_key_weather') || ''
    }
};

// --- MODULE A: VDOT CORE LOGIC ---

function calculateVDOT(raceTimeSec, distanceMeters) {
    const raceTimeMin = raceTimeSec / 60;
    const percentageVO2Max = 0.8 +
        0.1894393 * Math.exp(-0.012778 * raceTimeMin) +
        0.2989558 * Math.exp(-0.1932605 * raceTimeMin);

    const vDOT = (-4.6 + 0.182258 * (distanceMeters / raceTimeMin) +
        0.000104 * Math.pow(distanceMeters / raceTimeMin, 2)) / percentageVO2Max;

    return Math.round(vDOT * 100) / 100;
}

function solveForTime(targetVDOT, distanceMeters) {
    let low = 10, high = 100000, mid, calcV;
    for (let i = 0; i < 50; i++) {
        mid = (low + high) / 2;
        calcV = calculateVDOT(mid, distanceMeters);
        if (Math.abs(calcV - targetVDOT) < 0.05) return mid;
        if (calcV > targetVDOT) low = mid;
        else high = mid;
    }
    return mid;
}

// --- MODULE C & D: WEATHER & CORRECTION (DEW POINT) ---

function calculateDewPoint(tempC, humPercent) {
    const a = 17.625;
    const b = 243.04;
    const alpha = Math.log(humPercent / 100) + ((a * tempC) / (b + tempC));
    return (b * alpha) / (a - alpha);
}

function correctPace(paceSecondsPerKm, tempC, humPercent) {
    const td = calculateDewPoint(tempC, humPercent);
    const thresholdTd = 15;
    let factor = 0;

    if (td > thresholdTd) {
        factor = (td - thresholdTd) * 0.01;
    }

    const correctedPace = paceSecondsPerKm * (1 + factor);

    return {
        correctedPace: correctedPace,
        dewPoint: td,
        factor: factor
    };
}

function getDynamicRange(vdot) {
    // Dynamic Pace Range Logic (Prompt 7)
    if (vdot >= 55) return 2.5; // +/- 2.5s (5s total)
    if (vdot >= 50) return 3.5; // +/- 3.5s (7s total)
    return 5.0;                 // +/- 5.0s (10s total)
}

// --- UTILS ---
function formatTime(seconds) {
    const min = Math.floor(seconds / 60);
    const sec = Math.round(seconds % 60);
    return `${min}:${sec.toString().padStart(2, '0')}`;
}

// --- APP CONTROLLER ---

document.addEventListener('DOMContentLoaded', () => {
    const btnCalculate = document.getElementById('btn-calculate');
    const settingsModal = document.getElementById('settings-modal');
    const closeStart = document.querySelector('.close-modal');
    const settingsTrigger = document.querySelector('.settings-trigger');
    const btnSaveSettings = document.getElementById('btn-save-settings');

    if (document.getElementById('apiKeyRunalyze')) {
        document.getElementById('apiKeyRunalyze').parentNode.style.display = 'none';
    }
    document.getElementById('apiKeyWeather').value = STATE.apikeys.weather;

    btnCalculate.addEventListener('click', runCalculation);
    settingsTrigger.addEventListener('click', () => settingsModal.classList.remove('hidden'));
    closeStart.addEventListener('click', () => settingsModal.classList.add('hidden'));
    btnSaveSettings.addEventListener('click', saveSettings);

    document.getElementById('distanceSelect').addEventListener('change', (e) => {
        const custom = document.getElementById('customDistance');
        if (e.target.value === 'custom') custom.classList.remove('hidden');
        else custom.classList.add('hidden');
    });

    document.getElementById('btn-refresh-weather').addEventListener('click', fetchWeather);

    // Initial Load
    fetchWeather();
    loadLastInput();
});

function loadLastInput() {
    try {
        const last = JSON.parse(localStorage.getItem('swiftpace_last_input'));
        if (last) {
            document.getElementById('distanceSelect').value = 'custom';
            document.getElementById('customDistance').classList.remove('hidden');
            document.getElementById('customDistance').value = last.dist;

            const h = Math.floor(last.time / 3600);
            const m = Math.floor((last.time % 3600) / 60);
            const s = Math.round(last.time % 60);

            document.getElementById('timeH').value = h;
            document.getElementById('timeM').value = m;
            document.getElementById('timeS').value = s;

            runCalculation();
        }
    } catch (e) { console.error("Load Error", e); }
}

function saveLastInput(dist, time) {
    localStorage.setItem('swiftpace_last_input', JSON.stringify({ dist, time }));
}

function saveSettings() {
    const weather = document.getElementById('apiKeyWeather').value;
    localStorage.setItem('swiftpace_key_weather', weather);
    STATE.apikeys.weather = weather;
    document.getElementById('settings-modal').classList.add('hidden');
    fetchWeather();
}

// --- CALCULATION ---

async function runCalculation() {
    const distSelect = document.getElementById('distanceSelect').value;
    let dist = distSelect === 'custom' ?
        parseFloat(document.getElementById('customDistance').value) :
        parseInt(distSelect);

    const h = parseInt(document.getElementById('timeH').value) || 0;
    const m = parseInt(document.getElementById('timeM').value) || 0;
    const s = parseInt(document.getElementById('timeS').value) || 0;
    const timeSec = (h * 3600) + (m * 60) + s;

    if (!dist || !timeSec) return alert("Please enter valid distance and time.");

    saveLastInput(dist, timeSec);

    // VDOT
    STATE.vdot = calculateVDOT(timeSec, dist);
    STATE.distance = dist;
    STATE.time = timeSec;

    document.getElementById('vdot-result').textContent = STATE.vdot;
    document.getElementById('results-section').classList.remove('hidden');
    document.getElementById('fitness-level').textContent = `Based on ${dist / 1000}km in ${formatTime(timeSec)}`;

    // Paces & Structures
    function solveForDist(targetV, time) {
        let low = 1000, high = 50000, d;
        for (let i = 0; i < 30; i++) {
            d = (low + high) / 2;
            let v = calculateVDOT(time, d);
            if (v < targetV) low = d; else high = d;
        }
        return high;
    }

    const dist1h = solveForDist(STATE.vdot, 3600);
    const rawPaceThreshold = 3600 / (dist1h / 1000);
    const paceThreshold = rawPaceThreshold + 3; // +3s Smoothing/Calibration

    const time15k = solveForTime(STATE.vdot, 15000);
    const pace15k = time15k / 15;

    const timeHM = solveForTime(STATE.vdot, 21097);
    const paceHM = timeHM / 21.097;

    const time30k = solveForTime(STATE.vdot, 30000);
    const pace30k = time30k / 30;

    STATE.paces = {
        threshold: paceThreshold,
        rep1k: pace15k,
        rep2k: paceHM,
        rep3k: pace30k
    };

    // Update V3.1 Summary Stats (Easy ~ 1.40x Raw Threshold to preserve previous calibration)
    document.getElementById('summary-threshold').textContent = formatTime(paceThreshold);
    document.getElementById('summary-easy').textContent = formatTime(rawPaceThreshold * 1.40);

    renderPaces();
    applyWeatherCorrection();
    updateHistory();
}

function renderPaces() {
    const tbodyTime = document.getElementById('paces-time');
    const tbodyDist = document.getElementById('paces-dist');
    tbodyTime.innerHTML = '';
    tbodyDist.innerHTML = '';

    // Dynamic Range Logic
    const rangeVal = getDynamicRange(STATE.vdot);
    const range = (p) => `${formatTime(p - rangeVal)} - ${formatTime(p + rangeVal)}`;

    // Table 1: Time-Based
    const rowsTime = [
        { type: 'Short Intervals', structure: '8-12 x 3-4 min', pace: STATE.paces.rep1k },
        { type: 'Medium Intervals', structure: '4-6 x 6-8 min', pace: STATE.paces.rep2k },
        { type: 'Long Intervals', structure: '3 x 10-12 min', pace: STATE.paces.rep3k },
    ];

    // Table 2: Distance-Based
    const rowsDist = [
        { type: '1K Repeats', structure: '8-12 x 1K', pace: STATE.paces.rep1k },
        { type: '2K Repeats', structure: '4-6 x 2K', pace: STATE.paces.rep2k },
        { type: '3K Repeats', structure: '3 x 3K', pace: STATE.paces.rep3k },
    ];

    rowsTime.forEach(r => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${r.type}</td><td>${r.structure}</td><td>${range(r.pace)} /km</td>`;
        tbodyTime.appendChild(tr);
    });

    rowsDist.forEach(r => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${r.type}</td><td>${r.structure}</td><td>${range(r.pace)} /km</td>`;
        tbodyDist.appendChild(tr);
    });
}

// --- WEATHER & HISTORY ---

async function fetchWeather() {
    if (!navigator.geolocation) return;
    updateWeatherStatus("Locating...");

    navigator.geolocation.getCurrentPosition(async (pos) => {
        const { latitude, longitude } = pos.coords;
        const key = STATE.apikeys.weather;

        if (!key) {
            // Updated Mock Data for V3.3
            updateWeatherUI({
                temp: 20,
                humidity: 50,
                feels_like: 21,
                wind_speed: 3.5,
                clouds: 10,
                visibility: 10000,
                name: "Simulation (No Key)"
            });
            return;
        }

        try {
            const res = await fetch(`https://api.openweathermap.org/data/2.5/weather?lat=${latitude}&lon=${longitude}&units=metric&appid=${key}`);
            const data = await res.json();

            if (data.main) {
                // Map API data to standard object
                updateWeatherUI({
                    temp: data.main.temp,
                    humidity: data.main.humidity,
                    feels_like: data.main.feels_like,
                    wind_speed: data.wind ? data.wind.speed : 0,
                    clouds: data.clouds ? data.clouds.all : 0,
                    visibility: data.visibility || 10000,
                    name: data.name || "Unknown Location"
                });
            }
        } catch (e) {
            console.error(e);
            updateWeatherStatus("Weather unavailable");
        }
    }, (err) => {
        console.error("Geo Error", err);
        updateWeatherUI({
            temp: 20,
            humidity: 50,
            feels_like: 21,
            wind_speed: 3.5,
            clouds: 10,
            visibility: 10000,
            name: "Simulation (Geo Blocked)"
        });
    }, { enableHighAccuracy: true, timeout: 10000 });
}

function updateWeatherStatus(msg) {
    document.getElementById('weather-location').textContent = msg;
}

function updateWeatherUI(data) {
    STATE.weather = {
        temp: data.temp,
        hum: data.humidity,
        feels_like: data.feels_like,
        wind: data.wind_speed,
        clouds: data.clouds,
        visibility: data.visibility,
        valid: true,
        location: data.name
    };

    // New V3.3 Grid Rendering would go here or in index modification.
    // For now we assume the DOM elements exist or will be created. 
    // We will target specific IDs that we will add to index.html.

    // Safety check for elements existing before trying to set them
    const safeSet = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    };

    safeSet('weather-location', data.name);

    // We'll trust the layout update to provide specific IDs for new metrics
    // Ideally we render the whole block here to be safe
    renderWeatherBlock();

    if (STATE.vdot > 0) applyWeatherCorrection();
}

function renderWeatherBlock() {
    const container = document.getElementById('weather-metrics-container');
    if (!container) return; // Wait for HTML update

    const w = STATE.weather;
    if (!w.valid) return;

    // We will populate this in valid HTML structure
    document.getElementById('val-temp').textContent = Math.round(w.temp) + "°C";
    document.getElementById('val-feels').textContent = Math.round(w.feels_like) + "°C";
    document.getElementById('val-wind').textContent = Math.round(w.wind) + " m/s";
    document.getElementById('val-hum').textContent = Math.round(w.hum) + "%";
    document.getElementById('val-clouds').textContent = w.clouds + "%";
    document.getElementById('val-uv').textContent = "N/A"; // Std API doesn't have UVI usually
}

function applyWeatherCorrection() {
    if (!STATE.weather.valid || !STATE.paces.threshold) return;

    const correction = correctPace(STATE.paces.threshold, STATE.weather.temp, STATE.weather.hum);
    const rangeVal = getDynamicRange(STATE.vdot);

    const baseMin = STATE.paces.threshold - rangeVal;
    const baseMax = STATE.paces.threshold + rangeVal;

    const correctedMin = correction.correctedPace - rangeVal;
    const correctedMax = correction.correctedPace + rangeVal;

    document.getElementById('pace-threshold').textContent = `${formatTime(baseMin)}-${formatTime(baseMax)}`;
    document.getElementById('pace-sweetspot').textContent = `${formatTime(correctedMin)}-${formatTime(correctedMax)}`;

    const td = Math.round(correction.dewPoint);
    const adjustmentFactor = (correction.factor * 100).toFixed(1);

    // Summary Block Logic
    const summaryBlock = document.getElementById('weather-summary-block');
    if (summaryBlock) {
        let condition = "Optimal";
        if (td > 24) condition = "Oppressive";
        else if (td > 20) condition = "Uncomfortable";
        else if (td > 15) condition = "Warm";
        else if (td < 5) condition = "Cool";

        summaryBlock.innerHTML = `
            Conditions: <strong>${condition}</strong><br>
            Temperature: ${Math.round(STATE.weather.temp)}°C | Humidity: ${Math.round(STATE.weather.hum)}% | Dew Point: ${td}°C<br>
            Altitude: 0m | Total Pace Adjustment: <strong>${adjustmentFactor}%</strong>
        `;
    }
}

function updateHistory() {
    const hist = JSON.parse(localStorage.getItem('swiftpace_history') || '[]');
    hist.push({ date: new Date().toISOString(), vdot: STATE.vdot });
    if (hist.length > 20) hist.shift();
    localStorage.setItem('swiftpace_history', JSON.stringify(hist));
    renderChart(hist);
}

let chart;
function renderChart(history) {
    const ctx = document.getElementById('vdotChart').getContext('2d');
    if (chart) chart.destroy();

    chart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: history.map(h => new Date(h.date).toLocaleDateString()),
            datasets: [{
                label: 'VDOT Progression',
                data: history.map(h => h.vdot),
                borderColor: '#FF3366',
                tension: 0.4
            }]
        },
        options: {
            responsive: true,
            plugins: {
                legend: { display: false }
            },
            scales: {
                y: { grid: { color: 'rgba(255,255,255,0.1)' } },
                x: { display: false }
            }
        }
    });
}
