cmake_minimum_required(VERSION 3.22)
project(labspice LANGUAGES C)
# NG_ROOT: unpacked and patched ngspice 47 tree, prepared by build.mjs
file(STRINGS "${NG_ROOT}/lab-sources.txt" rel)
foreach(s ${rel})
  list(APPEND srcs "${NG_ROOT}/vendor/ngspice/${s}")
endforeach()
set(R "${NG_ROOT}/vendor/ngspice")
add_executable(labspice ${srcs} "${CMAKE_CURRENT_LIST_DIR}/labspice.c")
set_target_properties(labspice PROPERTIES C_STANDARD 99 SUFFIX .mjs)
target_include_directories(labspice PRIVATE "${NG_ROOT}/cmake/config" "${R}/src/include" "${R}/src"
  "${R}/src/spicelib/devices" "${R}/src/frontend" "${R}/src/maths/poly" "${R}/src/include/cppduals")
target_compile_definitions(labspice PRIVATE HAVE_CONFIG_H SIMULATOR SHAREDSPICE_version="47")
target_compile_options(labspice PRIVATE -O3 -w -sSUPPORT_LONGJMP=wasm)
target_link_options(labspice PRIVATE -O3 -sSUPPORT_LONGJMP=wasm -sMODULARIZE=1 -sEXPORT_ES6=1
  -sEXPORT_NAME=createLabspice -sENVIRONMENT=worker,node -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864
  -sSTACK_SIZE=4194304 -sFILESYSTEM=1 -sEXIT_RUNTIME=0 -sDYNAMIC_EXECUTION=0
  "-sEXPORTED_FUNCTIONS=_malloc,_free"
  "-sEXPORTED_RUNTIME_METHODS=UTF8ToString,stringToNewUTF8,HEAPF32,HEAPF64")
# function names in the binary, for "node --cpu-prof"
option(LAB_PROFILE "keep function names" OFF)
if(LAB_PROFILE)
  target_link_options(labspice PRIVATE --profiling-funcs)
endif()
