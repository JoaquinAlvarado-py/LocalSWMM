cmake_minimum_required(VERSION 3.21)
project(LocalSWMM LANGUAGES C CXX)
if(NOT EMSCRIPTEN OR NOT ENGINE_ROOT OR NOT ENGINE_SHA OR NOT ENGINE_BRANCH)
    message(FATAL_ERROR "Run python scripts/build-engine.py with the activated Emscripten SDK")
endif()

# Use the engine's own source list and feature switches, as in openswmm.engine.wasm.
# Its legacy library is declared SHARED but excluded from the WASM build.
set_property(GLOBAL PROPERTY TARGET_SUPPORTS_SHARED_LIBS TRUE)
string(APPEND CMAKE_CXX_FLAGS " -pthread -fopenmp -fwasm-exceptions")
string(APPEND CMAKE_C_FLAGS " -pthread")
foreach(lang C CXX)
    set(OpenMP_${lang}_FLAGS "-fopenmp" CACHE STRING "" FORCE)
    set(OpenMP_${lang}_LIB_NAMES "" CACHE STRING "" FORCE)
endforeach()
foreach(opt BUILD_SHARED_LIBS OPENSWMM_WITH_GEOPACKAGE OPENSWMM_WITH_HDF5
            OPENSWMM_2D_HDF5_OUTPUT OPENSWMM_BUILD_GPU_PLUGIN OPENSWMM_ENABLE_WEBGPU
            OPENSWMM_BUILD_PYTHON OPENSWMM_INSTALL OPENSWMM_BUILD_TESTS)
    set(${opt} OFF CACHE BOOL "" FORCE)
endforeach()
set(OPENSWMM_BUILD_2D ON CACHE BOOL "" FORCE)
add_subdirectory("${ENGINE_ROOT}" engine EXCLUDE_FROM_ALL)

# The archive has no .git. Stamp HydroCouple's revision, not the parent repository.
foreach(key PROJECT_NAME PROJECT_VERSION PROJECT_VERSION_MAJOR PROJECT_VERSION_MINOR
            PROJECT_VERSION_PATCH OPENSWMM_PRERELEASE OPENSWMM_FULL_VERSION)
    get_directory_property(${key} DIRECTORY "${ENGINE_ROOT}" DEFINITION ${key})
endforeach()
set(OPENSWMM_GIT_HASH "${ENGINE_SHA}")
set(BUILD_BRANCH "${ENGINE_BRANCH}")
set(BUILD_DATE "${ENGINE_DATE}")
configure_file("${ENGINE_ROOT}/include/version.h.in" engine/include/version.h @ONLY)
file(WRITE "${CMAKE_CURRENT_BINARY_DIR}/engine-version.txt" "${OPENSWMM_FULL_VERSION}\n")

# The output implementation uses std::nothrow without including <new>.
set_property(SOURCE "${ENGINE_ROOT}/src/engine/output/openswmm_output_impl.cpp"
    TARGET_DIRECTORY openswmm_engine APPEND PROPERTY COMPILE_OPTIONS "-include" "new")
target_sources(openswmm_engine PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/surface.cpp")
add_executable(swmm6wasm module.cpp)
target_link_libraries(swmm6wasm PRIVATE openswmm_engine)
target_link_options(swmm6wasm PRIVATE -pthread -fopenmp -fwasm-exceptions --no-entry
    -sWASM=1 -sMODULARIZE=1 -sEXPORT_NAME=createOpenSwmm2D -sENVIRONMENT=web,worker
    -sALLOW_MEMORY_GROWTH=1 -sFILESYSTEM=1 -sPTHREAD_POOL_SIZE=4 -sPTHREAD_POOL_SIZE_STRICT=0
    -sEXPORTED_RUNTIME_METHODS=cwrap,FS,getValue,HEAPF64,HEAP32
    -sINITIAL_MEMORY=134217728 -sSTACK_SIZE=5242880
    -sEXPORTED_FUNCTIONS=_malloc,_free,_localswmm_flush_surface,_swmm_engine_create,_swmm_engine_destroy,_swmm_engine_open,_swmm_engine_initialize,_swmm_engine_start,_swmm_engine_step,_swmm_engine_stride,_swmm_engine_end,_swmm_engine_report,_swmm_engine_close,_swmm_2d_triangle_count,_swmm_2d_get_depths_bulk,_swmm_2d_get_heads_bulk,_swmm_2d_get_stat_max_velocities,_swmm_2d_get_continuity_error,_swmm_2d_get_solver_steps,_swmm_2d_get_mass_balance,_swmm_2d_vertex_count,_swmm_2d_get_edge_flux_bulk,_swmm_2d_edge_get_geometry_bulk,_swmm_2d_vertex_get_render_depths_bulk,_swmm_2d_vertex_get_heads_bulk,_swmm_2d_vertex_get_xyz_bulk,_swmm_node_count,_swmm_node_get_heads_bulk,_swmm_node_get_depths_bulk,_swmm_node_get_volumes_bulk,_swmm_node_set_lateral_inflow,_swmm_node_set_pond_area,_swmm_get_last_error_msg,_swmm_get_error_count,_swmm_get_error_at,_swmm_2d_triangle_get_vertices,_swmm_2d_get_stat_max_depths)
