#include "sleep_clock.h"

#include <cstdio>
#include <ctime>

namespace {

time_t LocalTime(int year, int month, int day, int hour, int minute) {
  std::tm ts = {};
  ts.tm_year = year - 1900;
  ts.tm_mon = month - 1;
  ts.tm_mday = day;
  ts.tm_hour = hour;
  ts.tm_min = minute;
  ts.tm_isdst = -1;
  return std::mktime(&ts);
}

bool Check(time_t ts, const char* expected) {
  const auto text = app::FormatSleepClock(ts);
  if (text == expected) return true;
  std::fprintf(stderr, "Expected [%s], got [%s]\n", expected, text.c_str());
  return false;
}

}  // namespace

int main() {
  if (!Check(0, "--:--\n--/-- 星期--") ||
      !Check(LocalTime(2026, 12, 12, 21, 8), "21:08\n12/12 星期六") ||
      !Check(LocalTime(2026, 12, 12, 23, 59) + 60, "00:00\n12/13 星期日") ||
      !Check(LocalTime(2026, 12, 31, 23, 59) + 60, "00:00\n01/01 星期五") ||
      !Check(LocalTime(2028, 2, 28, 23, 59) + 60, "00:00\n02/29 星期二")) return 1;
  return 0;
}
