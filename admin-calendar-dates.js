function pad(value) {
  return String(value).padStart(2, "0");
}

export function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDate(value) {
  const [year, month, day] = String(value).split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function todayKey() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
}

export function addDays(value, amount) {
  const date = parseDate(value);
  date.setDate(date.getDate() + amount);
  return dateKey(date);
}

// Holiday labels are informational until the user explicitly excludes dates.
// Korean lunar dates converted with KoreanLunarCalendar (설날, 부처님오신날, 추석).
const lunarDates = {
  2024:["02-10","05-15","09-17"], 2025:["01-29","05-05","10-06"],
  2026:["02-17","05-24","09-25"], 2027:["02-07","05-13","09-15"],
  2028:["01-27","05-02","10-03"], 2029:["02-13","05-20","09-22"],
  2030:["02-03","05-09","09-12"], 2031:["01-23","05-28","10-01"],
  2032:["02-11","05-16","09-19"], 2033:["01-31","05-06","09-08"],
  2034:["02-19","05-25","09-27"], 2035:["02-08","05-15","09-16"]
};
const holidayYears = new Map();
export function holidayName(key) {
  const year = Number(key.slice(0,4));
  if (holidayYears.has(year)) return holidayYears.get(year).get(key) || "";
  const days = new Map(), substitutes = new Set();
  const day = md => year + "-" + md;
  function mark(date, name, rule = "") {
    const weekday = parseDate(date).getDay();
    const existing = days.get(date);
    if (rule && (weekday === 0 || (rule === "weekend" && weekday === 6) || (existing && weekday !== 6))) {
      substitutes.add(date);
    }
    days.set(date, existing ? existing + "·" + name : name);
  }
  mark(day("01-01"),"신정");
  mark(day("06-06"),"현충일");
  const fixed = {"03-01":"삼일절","05-05":"어린이날","08-15":"광복절","10-03":"개천절","10-09":"한글날","12-25":"크리스마스"};
  if (year >= 2026) Object.assign(fixed, {"05-01":"노동절","07-17":"제헌절"});
  for (const [md,name] of Object.entries(fixed)) mark(day(md),name,"weekend");
  if (lunarDates[year]) {
    const [seol,buddha,chuseok] = lunarDates[year];
    mark(day(buddha),"부처님오신날","weekend");
    for (const [md,name] of [[seol,"설날"],[chuseok,"추석"]]) {
      for (const n of [-1,0,1]) mark(addDays(day(md),n), n ? (name==="설날"?"설 연휴":"추석 연휴") : name,"sunday");
    }
  }
  const special = {"2024-04-10":"총선","2024-10-01":"임시공휴일","2025-01-27":"임시공휴일","2025-06-03":"대선","2026-06-03":"지방선거"};
  for (const [date,name] of Object.entries(special)) if (date.startsWith(year+"-")) mark(date,name);
  for (const date of [...substitutes].sort()) {
    let next = addDays(date,1);
    while (days.has(next) || [0,6].includes(parseDate(next).getDay())) next = addDays(next,1);
    mark(next,"대체공휴일");
  }
  holidayYears.set(year,days);
  return days.get(key) || "";
}
