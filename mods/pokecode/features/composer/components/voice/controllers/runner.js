import {
  MAX_MS,
  WAV_HEADER_BYTES,
  clipVerdict,
  isPhantom,
  levelOf,
  peakOf,
  recordFailure,
  sizeOf,
} from "../voice.model.js";

export const FFMPEG = "/opt/homebrew/bin/ffmpeg";
export const WHISPER = "/opt/homebrew/bin/whisper-cli";
export const MODEL_FILE = "ggml-large-v3-turbo-q5_0.bin";
export const VOICE_DIR = "~/.local/share/pokecode/voice";
export const SCRATCH_DIR = "~/.local/state/pokecode/voice";

const STALE_MINUTES = "+10";
const THREADS = 8;
const TRANSCRIBE_TIMEOUT_MS = 120000;
const EXEC_SLACK_MS = 30000;
const EXEC_CAP_MS = 600000;
const POLL_SECONDS = "0.05";
const STOP_WAIT_POLLS = 60;
const BEAT_CHECK_POLLS = 20;
const BEAT_STALE_SECONDS = 3;
const LEVEL_WINDOW_SAMPLES = 800;
const LEVEL_KEY = "lavfi.astats.Overall.RMS_level";
const LEVEL_GRAPH = `[0:a]aformat=sample_rates=16000:channel_layouts=mono,asplit[a][b];[b]asetnsamples=n=${LEVEL_WINDOW_SAMPLES}:p=0,astats=metadata=1:reset=1,ametadata=mode=print:key=${LEVEL_KEY}[l]`;

const CHECK_SCRIPT = 'for path in "$@"; do [ -f "$path" ] || echo "$path"; done';

const RECORD_SCRIPT = `
: > "$5"
"$2" -hide_banner -nostats -loglevel info -nostdin -f avfoundation -i ":default" -filter_complex "${LEVEL_GRAPH}" -t "$4" -map "[l]" -f null - -t "$4" -map "[a]" -c:a pcm_s16le -y "$3" 2>"$6" &
pid=$!
poll=0
while kill -0 "$pid" 2>/dev/null; do
  if [ -e "$1" ] && { [ -e "$3" ] || [ "$poll" -ge ${STOP_WAIT_POLLS} ]; }; then
    kill -TERM "$pid"
    wait "$pid"
    exit 0
  fi
  if [ $((poll % ${BEAT_CHECK_POLLS})) -eq 0 ]; then
    beat=$(/usr/bin/stat -f %m "$5" 2>/dev/null || echo 0)
    if [ $(($(/bin/date +%s) - beat)) -gt ${BEAT_STALE_SECONDS} ]; then
      kill -TERM "$pid"
      wait "$pid"
      /bin/rm -f "$1" "$3" "$5" "$6" "$7"
      exit 0
    fi
  fi
  /usr/bin/tail -n 2 "$6" > "$7" 2>/dev/null
  poll=$((poll + 1))
  /bin/sleep ${POLL_SECONDS}
done
wait "$pid"
code=$?
[ "$code" -eq 0 ] || /usr/bin/grep -v -e "${LEVEL_KEY}" -e "frame:" "$6" >&2
exit "$code"
`;

const messageOf = (error) => String(error?.message ?? error);

function missingError(paths) {
  return Object.assign(new Error(`missing: ${paths.join(", ")}`), { reason: "missing" });
}

export function whisperArgs({ model, wav, threads = THREADS }) {
  return ["-m", model, "-f", wav, "-l", "auto", "-nt", "-np", "-sns", "-t", String(threads)];
}

export function recordArgs({ stop, ffmpeg, wav, seconds, beat, log, level }) {
  return ["-c", RECORD_SCRIPT, "sh", stop, ffmpeg, wav, String(seconds), beat, log, level];
}

async function peakDbOf(exec, ffmpeg, wav) {
  const result = await exec(ffmpeg, [
    "-hide_banner",
    "-nostats",
    "-i",
    wav,
    "-af",
    "volumedetect",
    "-f",
    "null",
    "-",
  ]).catch(() => null);
  if (result === null || result.code !== 0) return null;
  return peakOf(result.stderr);
}

async function bytesOf(exec, wav) {
  const result = await exec("/usr/bin/stat", ["-f", "%z", wav]).catch(() => null);
  if (result === null || result.code !== 0) return null;
  return sizeOf(result.stdout);
}

async function clipOf(exec, ffmpeg, wav) {
  const bytes = await bytesOf(exec, wav);
  if (bytes === null || bytes <= WAV_HEADER_BYTES) return { bytes, peakDb: null };
  return { bytes, peakDb: await peakDbOf(exec, ffmpeg, wav) };
}

/** @param {{ readText?: (...args: any[]) => any, [key: string]: any }} options */
export function createRunner({
  exec,
  readText = async () => null,
  dir,
  voiceDir,
  ffmpeg = FFMPEG,
  whisper = WHISPER,
  now = Date.now,
  maxMs = MAX_MS,
}) {
  const model = `${voiceDir}/models/${MODEL_FILE}`;
  const seconds = Math.ceil(maxMs / 1000);
  let counter = 0;

  async function missing() {
    const result = await exec("/bin/sh", ["-c", CHECK_SCRIPT, "sh", ffmpeg, whisper, model]);
    return result.stdout.split("\n").filter((line) => line !== "");
  }

  async function sweep() {
    await exec("/usr/bin/find", [
      dir,
      "-maxdepth",
      "1",
      "-type",
      "f",
      "(",
      "-name",
      "*.wav",
      "-o",
      "-name",
      "*.stop",
      "-o",
      "-name",
      "*.beat",
      "-o",
      "-name",
      "*.log",
      "-o",
      "-name",
      "*.level",
      ")",
      "-mmin",
      STALE_MINUTES,
      "-delete",
    ]).catch(() => null);
  }

  async function prepare() {
    await exec("/bin/mkdir", ["-p", "-m", "700", dir]);
    await exec("/bin/chmod", ["700", dir]).catch(() => null);
    await sweep();
  }

  function sessionOf(wav, stop, beat, log, level) {
    let stopped = false;
    let quiet = false;
    const recording = exec(
      "/bin/sh",
      recordArgs({ stop, ffmpeg, wav, seconds, beat, log, level }),
      { timeout: Math.min(EXEC_CAP_MS, maxMs + EXEC_SLACK_MS) }
    );
    const clean = () => exec("/bin/rm", ["-f", wav, stop, beat, log, level]).catch(() => null);

    const done = recording.then(
      async (result) => {
        const reason = recordFailure(result);
        if (reason !== null) return { ok: false, reason };
        const verdict = clipVerdict(await clipOf(exec, ffmpeg, wav));
        if (verdict === "permission" || verdict === "empty") return { ok: false, reason: verdict };
        quiet = verdict === "quiet";
        return { ok: true };
      },
      () => ({ ok: false, reason: "failed" })
    );

    return {
      wav,
      done,
      beat() {
        return exec("/usr/bin/touch", [beat]).catch(() => null);
      },
      async level() {
        return levelOf(await readText(level).catch(() => null));
      },
      async stop() {
        if (stopped) return;
        stopped = true;
        await exec("/usr/bin/touch", [stop]).catch(() => null);
      },
      async transcribe() {
        try {
          const result = await exec(whisper, whisperArgs({ model, wav }), {
            timeout: TRANSCRIBE_TIMEOUT_MS,
          });
          if (result.code !== 0)
            throw new Error(
              messageOf(
                result.stderr.split("\n").find((line) => line.includes("error")) ??
                  "transcription failed"
              )
            );
          if (isPhantom({ quiet, text: result.stdout })) return "";
          return result.stdout;
        } finally {
          await clean();
        }
      },
      discard: clean,
    };
  }

  async function open() {
    const absent = await missing();
    if (absent.length > 0) throw missingError(absent);
    await prepare();
    counter += 1;
    const id = `${now()}-${counter}`;
    return sessionOf(
      `${dir}/${id}.wav`,
      `${dir}/${id}.stop`,
      `${dir}/${id}.beat`,
      `${dir}/${id}.log`,
      `${dir}/${id}.level`
    );
  }

  return { open, missing, sweep };
}
