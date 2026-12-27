// The game asks for work and takes finished bytes. Only this thread touches the folder.
#include <SDL3/SDL.h>
#include <stdint.h>
#include <string.h>
#include <stdio.h>
#ifdef _WIN32
#include <windows.h>
#define pid() GetCurrentProcessId()
#else
#include <sys/file.h>
#include <fcntl.h>
#include <unistd.h>
#define pid() getpid()
#endif

double bones_plat_unix_ms(void) {
  SDL_Time t;
  return SDL_GetCurrentTime(&t) ? (double)(t / 1000000) : 0;
}

enum { LIVE, ROUND, CURSOR, HISTORY, SAVE, REPLY, JOBS };
typedef struct { int state, size; uint32_t skip; uint8_t *data; } Job;
static struct {
  char dir[2048];
  Job job[JOBS];
  SDL_Semaphore *wake;
  SDL_Thread *thread;
  int stop;
  Job final;
  Sint64 history_size;
} box;

static int save(const char *path, const uint8_t *data, size_t n) {
  char tmp[2112];
  snprintf(tmp, sizeof tmp, "%s.%lu.tmp", path, (unsigned long)pid());
  if (SDL_SaveFile(tmp, data, n) && SDL_RenamePath(tmp, path)) return 0;
  SDL_RemovePath(tmp);
  return -2;
}

// A crash can leave even the last UTF-8 character unfinished. Leave that line alone.
static int append(SDL_IOStream *f, const Job *j) {
  Sint64 end = SDL_GetIOSize(f);
  uint8_t last = '\n';
  if (end < 0 || end != box.history_size ||
      (end && (SDL_SeekIO(f, -1, SDL_IO_SEEK_END) < 0 || SDL_ReadIO(f, &last, 1) != 1))) return -2;
  if (SDL_SeekIO(f, 0, SDL_IO_SEEK_END) < 0) return -2;
  size_t n = j->size + 1 + (last != '\n');
  uint8_t *line = SDL_malloc(n);
  if (!line) return -2;
  line[0] = line[n - 1] = '\n';
  memcpy(line + (last != '\n'), j->data, j->size);
  int result = SDL_WriteIO(f, line, n) == n ? 0 : -2;
  SDL_free(line);
  return result;
}

// Two games can have seen the same tail. Check it again under a short lock, through close.
static int write_reply(const char *path, Job *j) {
#ifdef _WIN32
  HANDLE lock = CreateMutexW(NULL, FALSE, L"Local\\BonesBloodTypesAppend");
  if (!lock) return -2;
  DWORD got = WaitForSingleObject(lock, 0);
  if (got != WAIT_OBJECT_0 && got != WAIT_ABANDONED) { CloseHandle(lock); return -2; }
#else
  int lock = open(path, O_RDWR | O_CREAT, 0600);
  if (lock < 0) return -2;
  if (flock(lock, LOCK_EX | LOCK_NB)) { close(lock); return -2; }
#endif
  SDL_IOStream *f = SDL_IOFromFile(path, "a+b");
  int n = f ? append(f, j) : -2;
  if (f && !SDL_CloseIO(f)) n = -2;
#ifdef _WIN32
  ReleaseMutex(lock);
  CloseHandle(lock);
#else
  close(lock);
#endif
  return n;
}

static int read_bytes(SDL_IOStream *f, Job *j, int kind) {
  Sint64 n = SDL_GetIOSize(f);
  if (n < j->skip) return -2;
  if (kind == ROUND && n > 65536) return -3;
  if (kind == HISTORY) {
    if (j->skip && n != box.history_size) return -2;
    box.history_size = n;
  }
  n -= j->skip;
  Sint64 start = kind == HISTORY && n > 131072 ? n - 131072 : 0;
  n -= start;
  if (!n) return 0;
  if (n > 1048576 || SDL_SeekIO(f, start, SDL_IO_SEEK_SET) < 0 || !(j->data = SDL_malloc((size_t)n))) return -2;
  return SDL_ReadIO(f, j->data, (size_t)n) == (size_t)n ? (int)n : -2;
}

static int work(int kind, Job *j) {
  static const char *names[] = { "live.json", "round.json", "cursor.json", "replies.jsonl", "live.json", "replies.jsonl" };
  char path[2080];
  snprintf(path, sizeof path, "%s/%s", box.dir, names[kind]);
  if (kind >= HISTORY && !SDL_CreateDirectory(box.dir)) return -2;
  if (kind == SAVE) return save(path, j->data, j->size);
  if (kind == REPLY) return write_reply(path, j);
  // Read through one open handle. A rename during this read shows up on the next poll.
  SDL_IOStream *f = SDL_IOFromFile(path, kind >= HISTORY ? "a+b" : "rb");
  if (!f) {
    SDL_PathInfo info;
    return kind < HISTORY && !SDL_GetPathInfo(path, &info) ? 0 : -2;
  }
  int n = read_bytes(f, j, kind);
  return SDL_CloseIO(f) ? n : -2;
}

// 0 free, 1 owned by the worker, 2 back with the frame. No lock around disk access.
static int SDLCALL run(void *unused) {
  for (;;) {
    SDL_WaitSemaphore(box.wake);
    int last = __atomic_load_n(&box.stop, __ATOMIC_ACQUIRE);
    for (int i = 0; i < JOBS; ++i) {
      Job *j = &box.job[i];
      if (__atomic_load_n(&j->state, __ATOMIC_ACQUIRE) != 1) continue;
      j->size = work(i, j);
      __atomic_store_n(&j->state, 2, __ATOMIC_RELEASE);
    }
    if (last) {
      Uint64 until = SDL_GetTicks() + 100;
      while (box.final.data && work(SAVE, &box.final) < 0) {
        if (SDL_GetTicks() >= until) { fprintf(stderr, "[bones] Blood Types could not write the last live.json\n"); break; }
        SDL_Delay(5);
      }
      return 0;
    }
  }
}

static void release_box(void) {
  SDL_WaitThread(box.thread, NULL);
  SDL_DestroySemaphore(box.wake);
  for (int i = 0; i < JOBS; ++i) SDL_free(box.job[i].data);
  SDL_free(box.final.data);
  memset(&box, 0, sizeof box);
}

uint32_t bones_plat_blood_types_start(uint32_t kind, uint32_t skip, const uint8_t *p, size_t n) {
  if (kind >= JOBS || n > 1048576 || (kind < SAVE && n)) return 0;
  if (box.stop) {
    if (SDL_GetThreadState(box.thread) != SDL_THREAD_COMPLETE) return 0;
    release_box();
  }
  if (!box.thread) {
    const char *d = SDL_getenv("BONES_BLOOD_TYPES");
    if (!d || !*d || strlen(d) >= sizeof box.dir) return 0;
    strcpy(box.dir, d);
    if (!(box.wake = SDL_CreateSemaphore(0))) return 0;
    if (!(box.thread = SDL_CreateThread(run, "bones blood types", NULL))) { SDL_DestroySemaphore(box.wake); return 0; }
  }
  Job *j = &box.job[kind];
  if (__atomic_load_n(&j->state, __ATOMIC_ACQUIRE) == 1) return 0;
  SDL_free(j->data);
  j->data = NULL;
  __atomic_store_n(&j->state, 0, __ATOMIC_RELEASE);
  if (n && !(j->data = SDL_malloc(n))) return 0;
  if (n) memcpy(j->data, p, n);
  j->size = (int)n;
  j->skip = skip;
  __atomic_store_n(&j->state, 1, __ATOMIC_RELEASE);
  SDL_SignalSemaphore(box.wake);
  return 1;
}

int32_t bones_plat_blood_types_poll(uint32_t kind, uint8_t *out, size_t n) {
  if (kind >= JOBS) return -2;
  Job *j = &box.job[kind];
  int s = __atomic_load_n(&j->state, __ATOMIC_ACQUIRE);
  if (s != 2) return s ? -1 : -2;
  int size = j->size;
  if (size > 0 && n < (size_t)size) return size;
  if (size > 0) memcpy(out, j->data, size);
  SDL_free(j->data);
  j->data = NULL;
  __atomic_store_n(&j->state, 0, __ATOMIC_RELEASE);
  return size;
}

void bones_plat_blood_types_close(const uint8_t *p, size_t n) {
  if (!box.thread || box.stop) return;
  if (n && (box.final.data = SDL_malloc(n))) {
    memcpy(box.final.data, p, n);
    box.final.size = (int)n;
  }
  __atomic_store_n(&box.stop, 1, __ATOMIC_RELEASE);
  SDL_SignalSemaphore(box.wake);
  Uint64 until = SDL_GetTicks() + 2000;
  while (SDL_GetThreadState(box.thread) != SDL_THREAD_COMPLETE) {
    if (SDL_GetTicks() >= until) return; // The worker still owns the box.
    SDL_Delay(1);
  }
  release_box();
}
