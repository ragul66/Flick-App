// Voice notes: the length limit, and never sending a voice note without sound
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';

jest.mock('../../../services/audioService', () => ({
  audioService: {
    startRecording: jest.fn(async () => ({ uri: 'file:///cache/note.m4a' })),
    stopRecording: jest.fn(async () => ({ uri: 'file:///cache/note.m4a', base64: 'data:audio/m4a;base64,AAAA' })),
    stopAudio: jest.fn(),
    playAudio: jest.fn(),
    canChangeSpeed: jest.fn(() => true),
    loadSpeed: jest.fn(async () => 1),
    nextSpeed: jest.fn(() => 1.5),
  },
}));
jest.mock('../../../services/permissions', () => ({ requestMicrophonePermission: jest.fn(async () => true) }));
jest.mock('../../../services/dialog', () => ({ appAlert: jest.fn() }));

const { audioService } = require('../../../services/audioService');
const { appAlert } = require('../../../services/dialog');
const { default: useVoiceNotes, MAX_VOICE_NOTE_SECONDS } = require('../useVoiceNotes');

jest.useFakeTimers();

function mount() {
  const sendMessage = jest.fn();
  const hook = {};
  function Probe() {
    Object.assign(hook, useVoiceNotes(sendMessage));
    return null;
  }
  act(() => {
    ReactTestRenderer.create(<Probe />);
  });
  return { hook, sendMessage };
}

const startRecording = async (hook) => {
  await act(async () => {
    await hook.handleStartAudioRecord();
  });
};

// Moves the clock on (as the phone's clock would) and lets the timer and the send finish
const recordFor = async (seconds) => {
  await act(async () => {
    jest.advanceTimersByTime(seconds * 1000);
  });
  await act(async () => {}); // the send that follows stopRecording
};

beforeEach(() => {
  jest.clearAllMocks();
});

test('the limit is 10 minutes, well under the server’s 10 MB at the recorder’s 96 kbps', () => {
  expect(MAX_VOICE_NOTE_SECONDS).toBe(600);
  expect((96000 / 8) * MAX_VOICE_NOTE_SECONDS).toBeLessThan(10 * 1024 * 1024 * 0.75);
});

test('a voice note is sent by itself when it reaches 10 minutes, once, and says so', async () => {
  const { hook, sendMessage } = mount();
  await startRecording(hook);

  await recordFor(MAX_VOICE_NOTE_SECONDS - 1);
  expect(sendMessage).not.toHaveBeenCalled();
  expect(hook.isRecordingAudio).toBe(true);

  await recordFor(1);
  expect(audioService.stopRecording).toHaveBeenCalledTimes(1);
  expect(sendMessage).toHaveBeenCalledTimes(1);
  const [text, metadata, media] = sendMessage.mock.calls[0];
  expect(text).toBe('🎙️ Voice message (10:00)');
  expect(metadata).toMatchObject({ type: 'audio', seconds: 600, uri: 'file:///cache/note.m4a' });
  expect(media).toMatchObject({ kind: 'audio', seconds: 600 });
  expect(hook.isRecordingAudio).toBe(false);
  expect(appAlert).toHaveBeenCalledWith('Voice note sent', expect.stringContaining('10 minutes'), expect.any(Array));

  // Time going on (and a late tap on send) sends nothing more
  await recordFor(30);
  await act(async () => {
    await hook.handleSendAudioRecord();
  });
  expect(sendMessage).toHaveBeenCalledTimes(1);
});

test('the time comes from the clock, so it is right after the screen was off', async () => {
  const { hook } = mount();
  await startRecording(hook);
  // Timers don't run while the screen is off: the clock moves 4 minutes, then one tick comes
  const realNow = Date.now();
  const spy = jest.spyOn(Date, 'now').mockReturnValue(realNow + 4 * 60 * 1000);
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  expect(hook.recordingSeconds).toBe(240);
  spy.mockRestore();
});

test('sending before the limit works as before, with no notice', async () => {
  const { hook, sendMessage } = mount();
  await startRecording(hook);
  await recordFor(12);
  await act(async () => {
    await hook.handleSendAudioRecord();
  });
  expect(sendMessage).toHaveBeenCalledTimes(1);
  expect(sendMessage.mock.calls[0][0]).toBe('🎙️ Voice message (0:12)');
  expect(appAlert).not.toHaveBeenCalled();
});

test('a recording that couldn’t be finished (e.g. too big for memory) isn’t sent as an empty voice note', async () => {
  audioService.stopRecording.mockRejectedValueOnce(Object.assign(new Error('too large'), { code: 'TOO_LARGE' }));
  const { hook, sendMessage } = mount();
  await startRecording(hook);
  await recordFor(5);
  await act(async () => {
    await hook.handleSendAudioRecord();
  });
  expect(sendMessage).not.toHaveBeenCalled();
  expect(appAlert).toHaveBeenCalledWith('Voice note not sent', expect.any(String), expect.any(Array));
  expect(hook.isRecordingAudio).toBe(false);
});
