# test/provision_mode — 配网模式编译期切换纯逻辑 host 测试（20261204_provision-mode-switch）。
# 覆盖：provision_mode_policy.h 的模式判定 / 重配门控 / 屏显三行（零 ESP 依赖）。
cmake_minimum_required(VERSION 3.16)
project(provision_mode_host_tests C CXX)

get_filename_component(PM_TEST_DIR ${CMAKE_CURRENT_LIST_DIR} ABSOLUTE)
get_filename_component(PROJ_ROOT ${PM_TEST_DIR}/../.. ABSOLUTE)

if(DEFINED ENV{IDF_PATH})
    set(IDF_PATH $ENV{IDF_PATH})
else()
    set(IDF_PATH "/home/leiyf/.espressif/v6.0.2/esp-idf")
endif()
set(UNITY_SRC ${IDF_PATH}/components/unity/unity/src)
if(NOT EXISTS ${UNITY_SRC}/unity.c)
    message(FATAL_ERROR "未找到 IDF Unity 源码（${UNITY_SRC}/unity.c）")
endif()

set(POLICY_INC ${PROJ_ROOT}/components/framework/provision/include)

# AC-98 / AC-39 / AC-40 / AC-41~43 派生单测（测试名带 AC 号）
add_executable(test_provision_mode_policy
    ${CMAKE_CURRENT_LIST_DIR}/test_provision_mode_policy.cc
    ${UNITY_SRC}/unity.c
)
target_include_directories(test_provision_mode_policy PRIVATE ${UNITY_SRC} ${POLICY_INC})
target_compile_options(test_provision_mode_policy PRIVATE -Wall -Wextra)
# 默认 AP 模式（未配置回落）：不定义 XZ_PROVISION_MODE_IS_BLE

# BLE 模式变体：以编译期宏注入，验证 BLE 分支的三行文案与重配门控
add_executable(test_provision_mode_policy_ble
    ${CMAKE_CURRENT_LIST_DIR}/test_provision_mode_policy_ble.cc
    ${UNITY_SRC}/unity.c
)
target_include_directories(test_provision_mode_policy_ble PRIVATE ${UNITY_SRC} ${POLICY_INC})
target_compile_definitions(test_provision_mode_policy_ble PRIVATE XZ_PROVISION_MODE_IS_BLE=1)
target_compile_options(test_provision_mode_policy_ble PRIVATE -Wall -Wextra)

# IP-7/IP-8/IP-11 静态装配断言（读真实源码与 defaults）
add_executable(test_provision_mode_static_it
    ${CMAKE_CURRENT_LIST_DIR}/test_provision_mode_static_it.cc
    ${UNITY_SRC}/unity.c
)
target_include_directories(test_provision_mode_static_it PRIVATE ${UNITY_SRC})
target_compile_definitions(test_provision_mode_static_it PRIVATE PROJ_ROOT="${PROJ_ROOT}")
target_compile_options(test_provision_mode_static_it PRIVATE -Wall -Wextra)

enable_testing()
add_test(NAME test_provision_mode_policy COMMAND test_provision_mode_policy)
add_test(NAME test_provision_mode_policy_ble COMMAND test_provision_mode_policy_ble)
add_test(NAME test_provision_mode_static_it COMMAND test_provision_mode_static_it)
