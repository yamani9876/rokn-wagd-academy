(function () {
  var user;
  var classId = "";
  var editingId = "";
  var app;

  function esc(value) {
    return PortalUi.escapeHtml(value);
  }

  function render() {
    var view = PortalData.snapshotFor(user);
    if (!classId || !view.classes.some(function (item) { return item.id === classId; })) {
      classId = view.classes.length ? view.classes[0].id : "";
    }
    var tabs = view.classes.map(function (item) {
      return "<button type=\"button\" class=\"tab" + (item.id === classId ? " on" : "") + "\" data-action=\"class\" data-id=\"" + esc(item.id) + "\">" + esc(item.name) + "</button>";
    }).join("");
    var schedule = view.schedule.slice().sort(function (a, b) { return a.time.localeCompare(b.time); }).map(function (item) {
      var room = view.classes.find(function (entry) { return entry.id === item.classId; });
      var link = String(item.zoomLink || "").trim();
      var editor = editingId === item.id
        ? "<form class=\"session-zoom-form\" data-session-zoom data-id=\"" + esc(item.id) + "\">" +
            "<input name=\"zoomLink\" type=\"url\" inputmode=\"url\" dir=\"ltr\" placeholder=\"https://zoom.us/j/...\" value=\"" + esc(link) + "\" aria-label=\"رابط Zoom\">" +
            "<button class=\"btn pink\" type=\"submit\">حفظ الرابط</button>" +
          "</form>"
        : "";
      return "<article class=\"card schedule\"><b>" + esc(item.time) + "</b><div><strong>" + esc(item.subject) + "</strong><span>" + esc(room ? room.name : "") + "</span></div>" +
        "<div class=\"session-actions\">" +
          "<button type=\"button\" class=\"btn ghost\" data-action=\"edit-zoom\" data-id=\"" + esc(item.id) + "\">تعديل الرابط</button>" +
          "<button type=\"button\" class=\"btn ghost\" data-action=\"copy-zoom\" data-id=\"" + esc(item.id) + "\">نسخ الرابط</button>" +
        "</div>" + editor +
      "</article>";
    }).join("");
    var today = PortalUi.todayISO();
    var rows = view.students.filter(function (student) { return student.classId === classId; }).map(function (student) {
      var mark = view.attendance.find(function (item) { return item.studentId === student.id && item.date === today; });
      var grades = view.grades.filter(function (item) { return item.studentId === student.id; })
        .map(function (item) { return esc(item.subject) + " " + esc(item.score); })
        .join(" · ");
      var subjects = PortalUi.SUBJECTS.map(function (subject) {
        return "<option value=\"" + esc(subject) + "\">" + esc(subject) + "</option>";
      }).join("");
      function att(status, label) {
        var on = mark && mark.status === status ? " on" : "";
        return "<button type=\"button\" class=\"chip" + on + "\" data-action=\"attend\" data-id=\"" + esc(student.id) + "\" data-status=\"" + status + "\">" + label + "</button>";
      }
      return (
        "<tr>" +
          "<td><strong>" + esc(student.name) + "</strong><div class=\"muted\">" + (grades || "لا درجات بعد") + "</div></td>" +
          "<td><div class=\"chips\">" + att("present", "حاضر") + att("late", "متأخر") + att("absent", "غائب") + "</div></td>" +
          "<td><form class=\"inline-form\" data-grade-form data-id=\"" + esc(student.id) + "\">" +
            "<select name=\"subject\" aria-label=\"مادة " + esc(student.name) + "\">" + subjects + "</select>" +
            "<input name=\"score\" type=\"number\" min=\"0\" max=\"100\" step=\"1\" required placeholder=\"الدرجة\" aria-label=\"درجة " + esc(student.name) + "\">" +
            "<button class=\"btn\" type=\"submit\">حفظ</button></form></td>" +
        "</tr>"
      );
    }).join("");

    app.innerHTML =
      "<p class=\"lede\">" + esc(view.settings.welcomeNote) + "</p>" +
      "<section class=\"panel\"><h2>جدول اليوم</h2>" +
      "<p class=\"muted\">لكل حصة رابط Zoom مستقل. التعديل يُحفظ في قاعدة البيانات ويظهر لبقية المستخدمين.</p>" +
        (schedule ? "<div class=\"schedule-list\">" + schedule + "</div>" : "<p class=\"muted\">لا توجد حصص مسندة إليك بعد. يطلب المدير ربطك بفصل.</p>") +
      "</section>" +
      "<section class=\"panel\"><div class=\"split\"><h2>الطلاب والدرجات</h2><span class=\"muted\">حضور " + esc(PortalUi.formatDate(today)) + "</span></div>" +
        (tabs ? "<div class=\"tabs\">" + tabs + "</div>" : "<p class=\"muted\">لم يُسند إليك فصل بعد.</p>") +
        (rows
          ? "<div class=\"table-wrap\"><table><thead><tr><th>الطالب</th><th>حضور اليوم</th><th>رصد درجة</th></tr></thead><tbody>" + rows + "</tbody></table></div>"
          : "") +
      "</section>" +
      "<section class=\"panel\"><h2>إعلانات المعلمين</h2>" +
        (view.announcements.map(function (item) {
          return "<article class=\"card\"><h3>" + esc(item.title) + "</h3><p>" + esc(item.body) + "</p><p class=\"muted\">" + esc(PortalUi.formatDate(item.date)) + "</p></article>";
        }).join("") || "<p class=\"muted\">لا توجد إعلانات.</p>") +
      "</section>";
  }

  function copyZoom(value) {
    var link = String(value || "").trim();
    if (!/^https?:\/\//i.test(link)) {
      PortalUi.toast("رابط هذه الحصة غير متاح بعد.");
      return;
    }
    function done() { PortalUi.toast("تم نسخ الرابط"); }
    function fail() { PortalUi.toast("تعذر نسخ الرابط."); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(done, fail);
      return;
    }
    try {
      var area = document.createElement("textarea");
      area.value = link;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
      done();
    } catch (error) {
      fail();
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    PortalAuth.ready().then(function () {
    if (PortalAuth.storageProblem()) {
      document.body.classList.remove("booting");
      document.getElementById("app").textContent = PortalAuth.storageProblem();
      return;
    }
    user = PortalAuth.requireRole("teacher");
    if (!user) return;
    PortalAuth.bindChrome();
    app = document.getElementById("app");
    document.body.classList.remove("booting");
    var academy = document.querySelector("[data-academy]");
    if (academy) academy.textContent = PortalData.settings().academyName;

    app.addEventListener("click", function (event) {
      var button = event.target.closest("[data-action]");
      if (!button) return;
      if (button.getAttribute("data-action") === "class") {
        classId = button.getAttribute("data-id");
        render();
        return;
      }
      if (button.getAttribute("data-action") === "edit-zoom") {
        var nextId = button.getAttribute("data-id");
        editingId = editingId === nextId ? "" : nextId;
        render();
        var field = app.querySelector("[data-session-zoom] input");
        if (field) field.focus();
        return;
      }
      if (button.getAttribute("data-action") === "copy-zoom") {
        var session = PortalData.snapshotFor(user).schedule.find(function (item) {
          return item.id === button.getAttribute("data-id");
        });
        copyZoom(session && session.zoomLink);
        return;
      }
      if (button.getAttribute("data-action") === "attend") {
        Promise.resolve(PortalData.markAttendance(button.getAttribute("data-id"), button.getAttribute("data-status"))).then(function (result) {
          PortalUi.toast(result && result.message);
          if (result && result.ok) render();
        });
      }
    });

    app.addEventListener("submit", function (event) {
      var form = event.target;
      if (!form || !form.matches) return;
      if (form.matches("[data-session-zoom]")) {
        event.preventDefault();
        var dataZoom = new FormData(form);
        Promise.resolve(PortalData.saveSessionZoom(form.getAttribute("data-id"), dataZoom.get("zoomLink"))).then(function (saveRes) {
          PortalUi.toast(saveRes && saveRes.message);
          if (saveRes && saveRes.ok) {
            editingId = "";
            render();
          }
        });
        return;
      }
      if (form.matches("[data-grade-form]")) {
        event.preventDefault();
        var data = new FormData(form);
        Promise.resolve(PortalData.saveGrade(form.getAttribute("data-id"), data.get("subject"), data.get("score"))).then(function (result) {
          PortalUi.toast(result && result.message);
          if (result && result.ok) render();
        });
      }
    });

    if (window.PortalData && PortalData.onUpdate) PortalData.onUpdate(render);
    render();
    });
  });
})();
