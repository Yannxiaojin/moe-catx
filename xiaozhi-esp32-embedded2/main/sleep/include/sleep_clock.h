#pragma once

#include <cstdio>
#include <ctime>
#include <string>

namespace app {

// 同一次本地时间取样生成两行，避免零点换日时时间、日期和星期不同步。
inline std::string FormatSleepClock(time_t now) {
  constexpr const char* kUnknown = "--:--\n--/-- 星期--";
  static constexpr const char* kWeek[] = {"日", "一", "二", "三", "四", "五", "六"};
  struct tm local = {};
  if (now < 100000 || !localtime_r(&now, &local) || local.tm_wday < 0 ||
      local.tm_wday >= 7 || local.tm_year < 70 || local.tm_year > 8099) {
    return kUnknown;
  }
  char text[40] = {};
  int len = std::snprintf(text, sizeof(text), "%02d:%02d\n%02d/%02d 星期%s",
                          local.tm_hour, local.tm_min,
                          local.tm_mon + 1, local.tm_mday, kWeek[local.tm_wday]);
  return (len > 0 && len < static_cast<int>(sizeof(text))) ? text : kUnknown;
}

}  // namespace app
