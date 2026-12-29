'use strict';
window.setupDictation = ({canRecord, request, unpair, voiceIssue, showVoiceIssue, feedback, updateComposer, toast, motion}) => {
  const {t} = window.GoUI;
  const $ = id => document.getElementById(id);
  const put = (node,text) => { node.textContent = text; };
  let voice = null;
  function stopVoice(note) {
    const take = voice;
    if (!take) return;
    voice = null;
    clearTimeout(take.timer);
    take.abort.abort();
    take.recorder?.cancel();
    if ($('voice').open) $('voice').close();
    motion?.voiceClosed();
    updateComposer();
    if (note) feedback(note);
  }

  function voicePhase(phase, title, hint) {
    voice.phase = phase;
    $('voice').dataset.phase = phase;
    put($('voice-title'), title);
    put($('voice-hint'), hint);
    $('voice-spinner').toggleAttribute('hidden', phase === 'recording');
    $('voice-wave').hidden = phase !== 'recording';
    $('voice-finish').disabled = phase !== 'recording';
    $('voice-finish').hidden = phase === 'upload';
    put($('voice-cancel'), phase === 'upload' ? t('discard') : t('cancel'));
    if ($('voice').open) motion?.voiceLayout();
  }

  function meter(take, level, seconds) {
    if (voice !== take || take.phase !== 'recording') return;
    const time = '00:' + String(Math.min(18, Math.floor(seconds))).padStart(2, '0');
    if ($('voice-time').textContent !== time) put($('voice-time'), time);
    // Only forward the existing level meter. No extra audio graph or samples.
    motion?.level(level);
  }

  async function finishVoice(take) {
    if (!take || voice !== take || take.phase !== 'recording') return;
    clearTimeout(take.timer);
    voicePhase('upload', t('upload'), t('uploadHint'));
    let pcm;
    try {
      pcm = await take.recorder.finish();
      if (voice !== take || document.hidden) return;
      if (pcm.byteLength < 9600) return stopVoice(t('shortAudio'));
      const result = await request('transcribe', pcm, take.abort);
      if (voice !== take || document.hidden) return;
      const text = typeof result.text === 'string' ? result.text.trim() : '';
      if (!text) return stopVoice(t('silence'));
      const field = $('task-text');
      field.value += (field.value && !/\s$/.test(field.value) ? '\n' : '') + text;
      field.scrollTop = field.scrollHeight;
      stopVoice();
      if (Array.from(field.value).length > 6000) feedback(t('tooLong'));
      else toast(t('voiceDraft'));
    } catch (error) {
      if (voice !== take) return;
      if (error.status === 401) return unpair(t('expired'));
      stopVoice();
      if (pcm) showVoiceIssue(error);
      else feedback(t('shortAudio'));
    } finally {
      pcm?.fill(0);
      if (voice === take) stopVoice();
    }
  }

  function startVoice(event) {
    // A page load, restored draft or programmatic click may never start capture.
    if (!event.isTrusted || event.currentTarget.disabled || document.hidden) return;
    const state = canRecord();
    if (voice || !state) return;
    const {role, permissions} = state.client;
    if (role !== 'phone' && role !== 'owner' && !(role==='guest' && permissions?.voice===true)) return;
    if (voiceIssue()) return showVoiceIssue();
    if (!window.isSecureContext || !window.TiinyVoice?.supported() || !$('voice').showModal || !$('voice').close) {
      return feedback(t('unsupported'));
    }
    const take = voice = {abort: new AbortController()};
    feedback();
    updateComposer();
    put($('voice-time'), '00:00');
    voicePhase('starting', t('opening'), t('openHint'));
    const fail = text => { if (voice === take) stopVoice(text); };
    take.timer = setTimeout(() => fail(t('voiceStartTimeout')), 25000);
    try {
      $('voice').showModal();
      motion?.voiceLayout();
      take.recorder = window.TiinyVoice.start({
        onReady() {
          if (voice !== take) return;
          clearTimeout(take.timer);
          voicePhase('recording', t('recording'), t('recordHint'));
          meter(take, 0, 0);
          take.timer = setTimeout(() => fail(t('stoppedVoice')), 20500);
        },
        onMeter: (level, seconds) => meter(take, level, seconds),
        onLimit: () => finishVoice(take),
        onError: (_, reason) => {
          if (reason === 'denied') return fail(t(role==='owner'?'micPermitOwner':'micPermit'));
          if (reason === 'input') return fail(t('micUnavailable'));
          fail(t('stoppedVoice'));
        }
      });
      if (take !== voice) take.recorder.cancel();
    } catch {
      fail(t('stoppedVoice'));
    }
  }


  $('voice-start').addEventListener('click', startVoice);
  $('voice-finish').addEventListener('click', () => finishVoice(voice));
  $('voice-cancel').addEventListener('click', () => stopVoice());
  $('voice').addEventListener('cancel', event => { event.preventDefault(); stopVoice(); });
  $('voice').addEventListener('close', () => { if (!$('voice').open) stopVoice(); });
  window.addEventListener('tiinygo-stop-dictation', () => stopVoice());
  return {stop: stopVoice, active: () => !!voice, check(device, permitted) {
    if (!permitted) return stopVoice();
    if (voice && voice.phase !== 'upload' && (device.accessDenied || !device.online || !device.asrReady)) {
      stopVoice();
      showVoiceIssue();
    }
  }};
};
