#include "core/SWMMEngine.hpp"

// Match HydroCouple's report boundary when the last stride ends between
// report times. The normal end() flush occurs after our last live API read.
extern "C" int localswmm_flush_surface(void* handle) noexcept {
    auto* engine = static_cast<openswmm::SWMMEngine*>(handle);
    if (!engine || !engine->surfaceRouter2D().isActive()) return 1;
    try {
        engine->surfaceRouter2D().flushPendingBatch(engine->context());
        return 0;
    } catch (...) {
        return 2;
    }
}
