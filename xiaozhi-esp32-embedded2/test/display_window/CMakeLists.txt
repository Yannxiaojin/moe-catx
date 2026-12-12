# test/display_window — moe 板窗口化局部送显判定 host 单元测试
# （specs/specs/board-moe 20261208_dirty-region-push，AC-32 / IP-9 断言①）。
#
# 覆盖对象（零 ESP/FreeRTOS 依赖纯逻辑）：
#   components/board_moe/include/moe_display_window.h —— MoeDecideDirtyWindow
#
# 用法（无需激活 IDF 环境，Unity 取 IDF 自带源码）：
#   bash test/run_all_host_tests.sh display_window

cmake_minimum_required(VERSION 3.16)
project(display_window_host_tests C CXX)

get_filename_component(DW_TEST_DIR ${CMAKE_CURRENT_LIST_DIR} ABSOLUTE)
get_filename_component(PROJ_ROOT ${DW_TEST_DIR}/../.. ABSOLUTE)

if(DEFINED ENV{IDF_PATH})
    set(IDF_PATH $ENV{IDF_PATH})
else()
    set(IDF_PATH "/home/leiyf/.espressif/v6.0.2/esp-idf")
endif()
set(UNITY_SRC ${IDF_PATH}/components/unity/unity/src)
if(NOT EXISTS ${UNITY_SRC}/unity.c)
    message(FATAL_ERROR "未找到 IDF Unity 源码（${UNITY_SRC}/unity.c）；请先激活 IDF 环境或设置 IDF_PATH")
endif()

# AC-32 窗口判定纯函数 host 单测（board_moe::MoeDecideDirtyWindow，零环境依赖）。
add_executable(test_moe_display_window
    ${CMAKE_CURRENT_LIST_DIR}/test_moe_display_window.cc
    ${UNITY_SRC}/unity.c
)
target_include_directories(test_moe_display_window PRIVATE
    ${UNITY_SRC}
    ${PROJ_ROOT}/components/board_moe/include   # moe_display_window.h（裸名引用）
)
target_compile_options(test_moe_display_window PRIVATE -Wall -Wextra)

# IP-9 静态装配断言（AC-33/34）：读真实源码 moe_display.cc 断言送显形态（非手定义）。
add_executable(test_moe_display_static_it
    ${CMAKE_CURRENT_LIST_DIR}/test_moe_display_static_it.cc
    ${UNITY_SRC}/unity.c
)
target_include_directories(test_moe_display_static_it PRIVATE ${UNITY_SRC})
target_compile_definitions(test_moe_display_static_it PRIVATE PROJ_ROOT="${PROJ_ROOT}")
target_compile_options(test_moe_display_static_it PRIVATE -Wall -Wextra)

enable_testing()
add_test(NAME moe_display_window COMMAND test_moe_display_window)
add_test(NAME moe_display_static_it COMMAND test_moe_display_static_it)