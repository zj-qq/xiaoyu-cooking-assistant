import { createOnlineRecognizer, OnlineRecognizerTypes, initASRModule } from '@sherpaw/asr';
import { loadVirtualData } from '@sherpaw/preloader';

const $ = (selector) => document.querySelector(selector);
const state = { timer: { seconds: 180, remaining: 180, status: 'idle', deadline: 0 }, page: 'home', editDate: null, year: new Date().getFullYear() };
let records = {};
let toastTimer;
const storageKey = 'xiaoyu-diet-records-v1';
function loadRecords() { try { const parsed = JSON.parse(localStorage.getItem(storageKey) || '{}'); records = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { records = {}; } }
function persistRecords() { localStorage.setItem(storageKey, JSON.stringify(records)); }

function notify(message) { const toast = $('#toast'); toast.textContent = message; toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2200); }
function request(action, data = {}) { if (action === 'open') showPage(data.page); if (action === 'timer-toggle') toggleTimer(); if (action === 'timer-start') startTimer(); if (action === 'timer-pause') pauseTimer(); if (action === 'timer-reset') resetTimer(); if (action === 'timer-adjust') adjustTimer(data.delta); if (action === 'diet-new') openForm(); if (action === 'diet-edit') openForm(data.date); if (action === 'diet-save') void saveRecord(); if (action === 'voice-command') runVoiceCommand(data.text); if (action === 'diet-dictate') dictateMeal(data.text); }
function showPage(page) { if (page !== 'voice' && voiceSession) finishVoiceRecognition('已停止监听。'); state.page = page; document.querySelectorAll('.view').forEach(view => view.classList.toggle('active', view.id === (page === 'form' ? 'record-form' : page))); if (page === 'diet') renderRecords(); }
function fmt(ms) { const sec = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`; }
function renderTimer() { if (state.timer.status === 'running') { state.timer.remaining = Math.max(0, state.timer.deadline - Date.now()); if (!state.timer.remaining) state.timer.status = 'finished'; } $('#time').textContent = fmt(state.timer.remaining); $('#toggle').textContent = state.timer.status === 'running' ? '暂停' : state.timer.status === 'paused' ? '继续' : '开始'; $('#timer-state').textContent = state.timer.status === 'finished' ? '时间到，辛苦啦' : state.timer.status === 'running' ? '正在计时' : state.timer.status === 'paused' ? '已暂停' : '准备好了就开始吧'; document.querySelectorAll('[data-action]').forEach(button => button.disabled = ['running', 'paused'].includes(state.timer.status)); }
function toggleTimer() { const t = state.timer; if (t.status === 'running') { t.remaining = Math.max(0, t.deadline - Date.now()); t.status = 'paused'; } else { if (t.status === 'finished') t.remaining = t.seconds * 1000; t.deadline = Date.now() + t.remaining; t.status = 'running'; } renderTimer(); }
function startTimer() { const t = state.timer; if (t.status === 'running') return; if (t.status === 'finished') t.remaining = t.seconds * 1000; t.deadline = Date.now() + t.remaining; t.status = 'running'; renderTimer(); }
function pauseTimer() { const t = state.timer; if (t.status !== 'running') return; t.remaining = Math.max(0, t.deadline - Date.now()); t.status = t.remaining ? 'paused' : 'finished'; renderTimer(); }
function resetTimer() { state.timer.remaining = state.timer.seconds * 1000; state.timer.status = 'idle'; renderTimer(); }
function adjustTimer(delta) { const t = state.timer; if (['running', 'paused'].includes(t.status)) return; t.seconds = Math.min(5999, Math.max(60, t.seconds + delta)); t.remaining = t.seconds * 1000; renderTimer(); }
function say(text) { if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) { notify('此浏览器没有可用的语音播报'); return; } window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(text); utterance.lang = 'zh-CN'; utterance.rate = 1.35; utterance.pitch = 1; const voices = window.speechSynthesis.getVoices(); utterance.voice = voices.find(voice => voice.lang?.toLowerCase().startsWith('zh')) || null; window.speechSynthesis.speak(utterance); }
function dictateMeal(text) { if (state.page !== 'form') openForm(); const value = String(text || '').trim(); const match = value.match(/^(早餐|早饭|午餐|午饭|晚餐|晚饭)(?:吃了|吃|是)?[，,:：\s]*(.+)$/); if (!match) { notify('请说“早餐吃了鸡蛋”这样的内容'); return; } const slot = /^(早餐|早饭)$/.test(match[1]) ? '0' : /^(午餐|午饭)$/.test(match[1]) ? '1' : '2'; $(`#meal-${slot}`).value = match[2].trim(); notify('已填入三餐表单，请检查后保存'); }
function runVoiceCommand(rawText) {
  const text = String(rawText || '').trim().replace(/[。！!，,？?\s]/g, '');
  if (!text) return;
  $('#voice-heard').textContent = `听到：${rawText}`;
  if (/^(你好|嗨|小鱼你好)$/.test(text)) { say('你好，我是小鱼。你可以让我打开页面或操作厨房定时。'); return; }
  const pages = [[/^(打开|进入)?(厨房)?定时(器)?$/, 'timer'], [/^(打开|进入)?三餐记录$/, 'diet'], [/^(打开|进入)?菜谱$/, 'recipes'], [/^(打开|进入)?试验(手册|记录)$/, 'notes'], [/^(回到|返回)?首页$/, 'home']];
  for (const [pattern, page] of pages) if (pattern.test(text)) { request('open', { page }); say(page === 'home' ? '回到首页了' : `已打开${page === 'timer' ? '厨房定时' : page === 'diet' ? '三餐记录' : page === 'recipes' ? '菜谱' : '试验手册'}`); return; }
  if (/^(重置|清零)(定时|计时|时间)?$/.test(text)) { request('timer-reset'); say('定时已重置'); return; }
  if (/^(加|增加|延长)(一分钟|一分|1分钟)$/.test(text)) { request('timer-adjust', { delta: 60 }); say('已增加一分钟'); return; }
  if (/^(减|减少|缩短)(一分钟|一分|1分钟)$/.test(text)) { request('timer-adjust', { delta: -60 }); say('已减少一分钟'); return; }
  if (/^(开始|启动)(计时|定时)?$/.test(text)) { request('timer-start'); say('定时开始了'); return; }
  if (/^暂停(计时|定时)?$/.test(text)) { request('timer-pause'); say('定时已暂停'); return; }
  if (/^(继续|恢复)(计时|定时)?$/.test(text)) { request('timer-start'); say('定时继续了'); return; }
  if (/^(新增|新建)(一条)?(三餐)?记录$/.test(text)) { request('diet-new'); say('已打开三餐记录表单'); return; }
  if (/^(早餐|早饭|午餐|午饭|晚餐|晚饭)(吃了|吃|是).+$/.test(text)) { request('diet-dictate', { text: rawText }); say('已填入三餐表单，请检查后保存'); return; }
  if (state.page === 'form') { request('diet-dictate', { text: rawText }); return; }
  notify('还不认识这句指令，可以照页面示例说');
}
const MODEL_CACHE = 'xiaoyu-asr-zh-small-v1';
const modelFiles = {
  model: new URL('./voice-model/sherpa-onnx-streaming-zipformer-small-ctc-zh-int8-2025-04-01/model.int8.onnx', import.meta.url),
  tokens: new URL('./voice-model/sherpa-onnx-streaming-zipformer-small-ctc-zh-int8-2025-04-01/tokens.txt', import.meta.url),
  vocab: new URL('./voice-model/sherpa-onnx-streaming-zipformer-small-ctc-zh-int8-2025-04-01/bbpe.model', import.meta.url)
};
let asrModule;
let recognizer;
let voiceSession;
let modelLoaded = false;
async function getCachedModelFile(name, url) {
  const cache = await caches.open(MODEL_CACHE);
  const key = new Request(new URL(`voice-model-cache/${name}`, document.baseURI));
  let response = await cache.match(key);
  if (!response) {
    response = await fetch(url);
    if (!response.ok) throw new Error('model-download');
    await cache.put(key, response.clone());
  }
  return new Uint8Array(await response.arrayBuffer());
}
async function prepareOfflineRecognition() {
  if (recognizer) return;
  if (!('caches' in window) || !navigator.mediaDevices?.getUserMedia) throw new Error('browser');
  const status = $('#voice-status');
  const modelData = {};
  const filenames = { model: 'model.int8.onnx', tokens: 'tokens.txt', vocab: 'bbpe.model' };
  let index = 0;
  for (const [name, url] of Object.entries(modelFiles)) {
    status.textContent = `正在下载中文离线语音包（${++index}/3）…`;
    modelData[filenames[name]] = await getCachedModelFile(name, url);
  }
  if (!asrModule) asrModule = await initASRModule();
  if (!modelLoaded) {
    asrModule.FS.mkdir('/xiaoyu-asr');
    loadVirtualData({ module: asrModule, parent: '/xiaoyu-asr', virtualData: modelData });
    modelLoaded = true;
  }
  recognizer = createOnlineRecognizer(asrModule, {
    type: OnlineRecognizerTypes.Zipformer2CTC,
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      zipformer2Ctc: { model: '/xiaoyu-asr/model.int8.onnx' },
      tokens: '/xiaoyu-asr/tokens.txt',
      bpeVocab: '/xiaoyu-asr/bbpe.model',
      modelingUnit: 'bpe',
      numThreads: 2,
      provider: 'cpu'
    },
    decodingMethod: 'greedy_search',
    enableEndpoint: 1
  });
  if (!recognizer.handle) throw new Error('model-init');
}
function resampleTo16k(input, sourceRate) {
  if (sourceRate === 16000) return input;
  const ratio = sourceRate / 16000;
  const output = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < output.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    output[i] = sum / Math.max(1, end - start);
  }
  return output;
}
function stopVoiceSession(message) {
  const session = voiceSession;
  if (!session) return;
  voiceSession = null;
  clearTimeout(session.timeout);
  try { session.processor.disconnect(); session.source.disconnect(); } catch {}
  session.stream.getTracks().forEach(track => track.stop());
  void session.context.close();
  $('#voice-listen').classList.remove('listening');
  if (message) $('#voice-status').textContent = message;
}
async function startVoiceRecognition() {
  const status = $('#voice-status');
  if (voiceSession) { finishVoiceRecognition('已停止监听。'); return; }
  if (!recognizer) { status.textContent = '请先点“下载离线语音包”，首次下载约 41 MB。'; return; }
  try {
    status.textContent = '正在请求麦克风权限…';
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const context = new AudioContext();
    if (context.state === 'suspended') await context.resume();
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    const asrStream = recognizer.createStream();
    voiceSession = { stream, context, source, processor, asrStream, timeout: setTimeout(() => finishVoiceRecognition('监听结束。'), 10000) };
    processor.onaudioprocess = event => {
      const active = voiceSession;
      if (!active) return;
      try {
        const samples = resampleTo16k(event.inputBuffer.getChannelData(0), context.sampleRate);
        active.asrStream.acceptWaveform(16000, samples);
        while (recognizer.isReady(active.asrStream)) recognizer.decode(active.asrStream);
        if (recognizer.isEndpoint(active.asrStream)) {
          const text = recognizer.getResult(active.asrStream)?.text?.trim() || '';
          if (text) finishVoiceRecognition('', text);
          else recognizer.reset(active.asrStream);
        }
      } catch { finishVoiceRecognition('识别出错，请重新准备语音包后再试。'); }
    };
    source.connect(processor);
    processor.connect(context.destination);
    status.textContent = '正在听，请说一句指令…';
    $('#voice-listen').classList.add('listening');
  } catch (error) {
    status.textContent = error?.name === 'NotAllowedError' ? '没有麦克风权限，请在 Chrome 网站设置中允许麦克风。' : '无法打开麦克风，请确认浏览器权限后重试。';
  }
}
function finishVoiceRecognition(message, recognizedText = '') {
  const active = voiceSession;
  if (!active) return;
  stopVoiceSession(message || (recognizedText ? '已识别，正在执行…' : '没有听清，再点麦克风试试。'));
  active.asrStream.free();
  if (recognizedText) {
    $('#voice-heard').textContent = `听到：${recognizedText}`;
    request('voice-command', { text: recognizedText });
  }
}
async function installOfflineRecognition() {
  const status = $('#voice-status');
  const button = $('#voice-install');
  button.disabled = true;
  try {
    await prepareOfflineRecognition();
    status.textContent = '离线语音包已准备好。以后可断网识别；点麦克风开始说话。';
  } catch (error) {
    status.textContent = error?.message === 'browser' ? '请在最新版 Chrome 的 HTTPS 页面中使用，并允许麦克风。' : error?.message === 'model-init' ? '模型文件已下载，但识别引擎初始化失败。' : '语音包准备失败，请确认网络和存储空间后重试。';
  } finally { button.disabled = false; }
}
function validDate(value) { const d = new Date(`${value}T12:00:00`); return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value && d.getFullYear() >= 2000 && d.getFullYear() <= 2099; }
function renderRecords() { $('#year').textContent = state.year; const rows = Object.entries(records).filter(([date]) => date.startsWith(`${state.year}-`)).sort(([a], [b]) => b.localeCompare(a)); $('#records').innerHTML = rows.length ? rows.map(([date, meals]) => `<tr data-date="${date}"><td>${date.slice(5).replace('-', '/')}</td>${meals.map(meal => `<td>${escapeHtml(meal || '未记录')}</td>`).join('')}</tr>`).join('') : '<tr><td colspan="4" class="muted">这一年还没有记录</td></tr>'; document.querySelectorAll('#records tr[data-date]').forEach(row => row.addEventListener('click', () => request('diet-edit', { date: row.dataset.date }))); }
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]); }
function openForm(date = null) { state.editDate = date; $('#form-title').textContent = date ? '编辑三餐' : '新增三餐'; const today = new Date().toISOString().slice(0, 10); $('#record-date').value = date || today; ['0', '1', '2'].forEach(i => { $(`#meal-${i}`).value = date ? records[date]?.[Number(i)] || '' : ''; }); showPage('form'); }
function saveRecord() { const date = $('#record-date').value; if (!validDate(date)) { notify('请选一个有效日期'); return; } const meals = ['0', '1', '2'].map(i => $(`#meal-${i}`).value.trim()); if (!meals.some(Boolean)) { notify('至少填写一餐再保存'); return; } if (records[date] && date !== state.editDate && !confirm('这个日期已有记录，要覆盖吗？')) return; records[date] = meals; try { persistRecords(); state.year = Number(date.slice(0, 4)); showPage('diet'); notify('记录已保存在这部手机上'); } catch { notify('手机存储空间不足，记录没有保存'); } }
document.addEventListener('click', event => { const open = event.target.closest('[data-open]'); if (open) request('open', { page: open.dataset.open }); if (event.target.closest('[data-home]')) request('open', { page: 'home' }); if (event.target.closest('[data-back]')) request('open', { page: 'home' }); const action = event.target.closest('[data-action]'); if (action?.dataset.action === 'plus') request('timer-adjust', { delta: 60 }); if (action?.dataset.action === 'minus') request('timer-adjust', { delta: -60 }); });
$('#toggle').addEventListener('click', () => request('timer-toggle')); $('#reset').addEventListener('click', () => request('timer-reset')); $('#add-record').addEventListener('click', () => request('diet-new')); $('#save-record').addEventListener('click', () => request('diet-save')); $('#prev-year').addEventListener('click', () => { state.year--; renderRecords(); }); $('#next-year').addEventListener('click', () => { state.year++; renderRecords(); });
$('#voice-listen').addEventListener('click', startVoiceRecognition); $('#voice-install').addEventListener('click', installOfflineRecognition); $('#voice-test').addEventListener('click', () => say('你好，同志，请问有什么可以帮您。我是你的做饭小助手，你可以叫我小鱼。')); $('#voice-stop').addEventListener('click', () => { stopVoiceSession('已停止监听和播报。'); if ('speechSynthesis' in window) window.speechSynthesis.cancel(); $('#voice-status').textContent = '已停止监听和播报。'; });
$('#voice-text-form').addEventListener('submit', event => { event.preventDefault(); const input = $('#voice-text'); request('voice-command', { text: input.value }); input.value = ''; });
function exportRecords() { const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), records }, null, 2)], { type: 'application/json' }); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `xiaoyu-records-${new Date().toISOString().slice(0, 10)}.json`; link.click(); URL.revokeObjectURL(link.href); }
async function importRecords(file) { try { const data = JSON.parse(await file.text()); if (data.version !== 1 || !data.records || typeof data.records !== 'object' || Array.isArray(data.records)) throw new Error(); const valid = {}; for (const [date, meals] of Object.entries(data.records)) { if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(meals) || meals.length !== 3 || meals.some(meal => typeof meal !== 'string')) throw new Error(); valid[date] = meals; } if (!confirm(`将导入 ${Object.keys(valid).length} 条记录，重复日期会由备份覆盖。继续吗？`)) return; records = { ...records, ...valid }; persistRecords(); renderRecords(); notify('记录导入完成'); } catch { notify('文件格式不正确，未导入'); } }
function initialize() { loadRecords(); renderTimer(); renderRecords(); if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register(new URL('service-worker.js', document.baseURI)).catch(() => {}); }
$('#export-records').addEventListener('click', exportRecords); $('#import-records').addEventListener('click', () => $('#import-file').click()); $('#import-file').addEventListener('change', event => { if (event.target.files[0]) void importRecords(event.target.files[0]); event.target.value = ''; });
setInterval(() => { if (state.timer.status === 'running') renderTimer(); }, 250); initialize();
