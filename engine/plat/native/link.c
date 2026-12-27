// The development link: one local client at a time, over a Unix socket or on Windows a named pipe, which only this user can open, speaking lines of text.
// Off unless BONES_LINK (socket path) and BONES_LINK_TOKEN are set. The first line a client sends must be the token.
#include "bones_plat.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
// lfd: -2 before the first question, -1 without a link; else there is one, on Unix this socket.
static int lfd = -2, authed; static char tok[128], in[65536]; static size_t inn;
static void hang_up(void);

// $BONES_LINK.start holds the pipelines compiled so far and whether a frame was drawn.
void bones_link_start(uint32_t pipelines, int drawn) { const char *p = getenv("BONES_LINK"); char f[256]; if (!p || !*p || (size_t)snprintf(f, sizeof f, "%s.start", p) >= sizeof f) return; FILE *h = fopen(f, "w"); if (h) { fprintf(h, "%u %d\n", pipelines, drawn); fclose(h); } }

// Each system has: `start`; `drop` closes the client, with `all` the way in too; `more` waits up to `ms` for a client, or for bytes of the one there is, and is 0 when nothing came;
// `push` hangs up on a tool that takes nothing for three seconds, so that it cannot hold the game.
#ifdef _WIN32
#include <windows.h>
// `cur` is served, and `next` waits for whoever dials meanwhile. Whatever goes on in the background tells the event of its OVERLAPPED.
static HANDLE cur, next; static OVERLAPPED come, rd, wr; static int reading; static char name[257]; static SECURITY_ATTRIBUTES only;
static int64_t now_ms(void) { return (int64_t)GetTickCount64(); }
// The name of the pipe is made of the last two parts of the path: ...\bones-AbC123\s is \\.\pipe\bones-AbC123-s. They stay the same however the folders before them are written (C:\Users\RUNNER~1),
// and every account of the machine can list pipes, so no user's name is in it. `door` in tools/agent/core.mjs has the same rule.
static int named(const char *p) {
  const char *a = p, *b = p; size_t m = 0, n = 0; while (*p) { size_t k = strcspn(p, "/\\"); if (k) { a = b; m = n; b = p; n = k; } p += k + (p[k] != 0); }
  return n && m < 256 && n < 256 && snprintf(name, sizeof name, "\\\\.\\pipe\\%.*s%s%.*s", (int)m, a, m ? "-" : "", (int)n, b) < (int)sizeof name; }
// Only this user may open the pipe, as with mode 0600.
static int mine(void) {
  static union { TOKEN_USER u; char room[256]; } me; static union { ACL a; char room[256]; } acl; static SECURITY_DESCRIPTOR d; HANDLE t; DWORD k; if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &t)) return 0;
  int ok = GetTokenInformation(t, TokenUser, &me, sizeof me, &k) && InitializeAcl(&acl.a, sizeof acl, ACL_REVISION) && AddAccessAllowedAce(&acl.a, ACL_REVISION, FILE_ALL_ACCESS, me.u.User.Sid) && InitializeSecurityDescriptor(&d, SECURITY_DESCRIPTOR_REVISION) && SetSecurityDescriptorDacl(&d, TRUE, &acl.a, FALSE);
  CloseHandle(t); only = (SECURITY_ATTRIBUTES){ sizeof only, &d, FALSE }; return ok; }
static int door(DWORD how) {
  next = CreateNamedPipeA(name, PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | how, PIPE_TYPE_BYTE | PIPE_REJECT_REMOTE_CLIENTS, 2, sizeof in, sizeof in, 0, &only); if (next == INVALID_HANDLE_VALUE) { next = NULL; return 0; }
  if (ConnectNamedPipe(next, &come) || GetLastError() != ERROR_IO_PENDING) SetEvent(come.hEvent); return 1; } // somebody was faster, and may have left again: reading will tell
// There is no link, or none any more.
static void deaf(void) { OVERLAPPED *o[] = { &come, &rd, &wr }; for (int i = 0; i < 3; i++) { if (o[i]->hEvent) CloseHandle(o[i]->hEvent); o[i]->hEvent = NULL; } }
static void start(void) {
  lfd = -1; const char *p = getenv("BONES_LINK"), *t = getenv("BONES_LINK_TOKEN");
  if (!p || !*p) return;
  if (!t || strlen(t) < 16 || strlen(t) >= sizeof tok || !named(p)) { fprintf(stderr, "[bones] link off: BONES_LINK needs a path whose last two names have under 247 bytes together, and BONES_LINK_TOKEN 16 to 127 characters\n"); return; }
  strcpy(tok, t); come.hEvent = CreateEventA(NULL, TRUE, FALSE, NULL); rd.hEvent = CreateEventA(NULL, TRUE, FALSE, NULL); wr.hEvent = CreateEventA(NULL, TRUE, FALSE, NULL);
  // The first of its name or none: nobody else can have made the pipe before.
  if (!come.hEvent || !rd.hEvent || !wr.hEvent || !mine() || !door(FILE_FLAG_FIRST_PIPE_INSTANCE)) { fprintf(stderr, "[bones] link off: %s: error %lu\n", name, GetLastError()); deaf(); return; }
  lfd = 0; }
// What was sent before stays in the pipe for the client to read.
static void drop(int all) {
  DWORD k; if (all) { lfd = -1; if (next) { CancelIoEx(next, &come); CloseHandle(next); } next = NULL; }
  if (reading) { CancelIoEx(cur, &rd); GetOverlappedResult(cur, &rd, &k, TRUE); reading = 0; }
  if (cur) CloseHandle(cur); cur = NULL; if (all) deaf(); }
static int more(int ms) {
  DWORD k; if (!cur) { if (!next && !door(0)) { Sleep((DWORD)ms); return 0; } if (WaitForSingleObject(come.hEvent, (DWORD)ms)) return 0; cur = next; door(0); return 1; }
  if (!reading && !(reading = ReadFile(cur, in + inn, (DWORD)(sizeof in - inn), NULL, &rd) || GetLastError() == ERROR_IO_PENDING)) { hang_up(); return 1; }
  if (WaitForSingleObject(rd.hEvent, (DWORD)ms)) return 0;
  reading = 0; if (GetOverlappedResult(cur, &rd, &k, FALSE) && k) inn += k; else hang_up(); return 1; }
// A write is over when all of it is in the pipe, and does not tell how much is: so small ones, or whoever reads slowly would seem to take nothing.
static void push(const uint8_t *p, size_t n) {
  while (cur && n) { DWORD k = n < 512 ? (DWORD)n : 512, done = 0; int on = WriteFile(cur, p, k, NULL, &wr) || GetLastError() == ERROR_IO_PENDING;
    if (on && WaitForSingleObject(wr.hEvent, 3000)) CancelIoEx(cur, &wr);
    if (on && GetOverlappedResult(cur, &wr, &done, TRUE) && done) { p += done; n -= done; } else hang_up(); } }
#else
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <time.h>
#include <unistd.h>
static int cfd = -1;
static void start(void) {
  lfd = -1; const char *p = getenv("BONES_LINK"), *t = getenv("BONES_LINK_TOKEN"); struct sockaddr_un a = { .sun_family = AF_UNIX };
  if (!p || !*p) return;
  if (!t || strlen(t) < 16 || strlen(t) >= sizeof tok || strlen(p) >= sizeof a.sun_path) { fprintf(stderr, "[bones] link off: BONES_LINK needs a path under %zu bytes and BONES_LINK_TOKEN 16 to 127 characters\n", sizeof a.sun_path); return; }
  strcpy(tok, t); strcpy(a.sun_path, p); signal(SIGPIPE, SIG_IGN); int s = socket(AF_UNIX, SOCK_STREAM, 0); if (s < 0) return;
  mode_t m = umask(0177); int r = bind(s, (struct sockaddr *)&a, sizeof a); umask(m);
  if (r || listen(s, 8)) { fprintf(stderr, "[bones] link off: %s: %s\n", p, strerror(errno)); close(s); return; }
  fcntl(s, F_SETFD, FD_CLOEXEC); lfd = s; }
static int64_t now_ms(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1000 + t.tv_nsec / 1000000; }
static void drop(int all) { if (all) { close(lfd); lfd = -1; } if (cfd >= 0) close(cfd); cfd = -1; }
static int more(int ms) {
  struct pollfd f = { .fd = cfd >= 0 ? cfd : lfd, .events = POLLIN }; int r = poll(&f, 1, ms); if (r <= 0) return 0;
  if (cfd < 0) { if ((cfd = accept(lfd, NULL, NULL)) < 0) return 0; fcntl(cfd, F_SETFD, FD_CLOEXEC); fcntl(cfd, F_SETFL, fcntl(cfd, F_GETFL, 0) | O_NONBLOCK); return 1; }
  ssize_t g = read(cfd, in + inn, sizeof in - inn); if (g > 0) inn += (size_t)g; else if (g == 0 || (errno != EINTR && errno != EAGAIN)) hang_up(); return 1; }
static void push(const uint8_t *p, size_t n) { while (cfd >= 0 && n) { ssize_t k = write(cfd, p, n); if (k > 0) { p += k; n -= (size_t)k; } else if (errno == EAGAIN || errno == EWOULDBLOCK) { struct pollfd f = { .fd = cfd, .events = POLLOUT }; if (poll(&f, 1, 3000) <= 0) hang_up(); } else if (errno != EINTR) hang_up(); } }
#endif

// With BONES_LINK_ONCE=1 the first client is the only one: when it is gone, by a crash too, so is the link, and the game ends.
static void hang_up(void) { const char *o = getenv("BONES_LINK_ONCE"); drop(authed && o && *o == '1'); authed = 0; inn = 0; }
// Compares every byte, so timing says nothing about the token.
static int same(const char *a, size_t n) { size_t k = strlen(tok); unsigned d = (unsigned)(n ^ k); for (size_t i = 0; i < k; i++) d |= (unsigned char)tok[i] ^ (unsigned char)(i < n ? a[i] : 0); return d == 0; }
// Copies the next line out. -1: no link, 0: nothing within wait_ms, else its length. With no room (n = 0) it only tells whether there is a link.
int32_t bones_plat_link_recv(uint32_t wait_ms, uint8_t *o, size_t n) {
  if (lfd == -2) start(); if (lfd < 0) return -1; if (!n) return 0; int64_t until = now_ms() + wait_ms, left;
  for (;;) {
    if (lfd < 0) return -1;
    char *e = inn ? memchr(in, '\n', inn) : NULL;
    if (e) { size_t k = (size_t)(e - in), all = k + 1; if (!authed) { if (!same(in, k)) { hang_up(); continue; } authed = 1; k = 0; } if (k > n) k = n; memcpy(o, in, k); inn -= all; memmove(in, in + all, inn); if (k) return (int32_t)k; continue; }
    if (inn == sizeof in) { hang_up(); continue; }
    left = until - now_ms(); if (left < 0 && wait_ms) return 0; if (!more(left > 0 ? (int)left : 0)) return 0; } }
void bones_plat_link_send(const uint8_t *p, size_t n) { if (!authed) return; push(p, n); push((const uint8_t *)"\n", 1); }
