#include <emscripten/emscripten.h>
#include "version.h"

// The worker checks the loaded binary against the requested engine revision.
extern "C" EMSCRIPTEN_KEEPALIVE const char* localswmm_engine_commit() {
    return OPENSWMM_BUILD_COMMIT;
}
