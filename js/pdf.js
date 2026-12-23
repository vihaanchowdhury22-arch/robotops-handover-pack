/* RobotIQ Handover Pack - PDF generator (uses jsPDF from a CDN). */
(function () {
  'use strict';

  const RO = window.RobotIQ;
  const PAGE_W = 210;
  const PAGE_H = 297;
  const M = 16;
  const RIGHT = PAGE_W - M;
  const CW = RIGHT - M;
  const BOTTOM = 276;
  const TOP_AFTER_HEADER = 28;

  const C = {
    ink: [21, 33, 30],
    ink2: [54, 67, 63],
    muted: [103, 114, 109],
    softMuted: [150, 160, 154],
    line: [216, 212, 202],
    lineSoft: [232, 229, 221],
    paper: [244, 241, 234],
    surface: [255, 253, 248],
    soft: [249, 247, 242],
    white: [255, 255, 255],
    accent: [210, 74, 36],
    accentDark: [173, 58, 25],
    accentSoft: [248, 228, 219],
    ok: [28, 117, 88],
    okSoft: [225, 240, 233],
    bad: [176, 53, 42],
    badSoft: [248, 226, 222],
    warn: [148, 98, 0],
    warnSoft: [248, 238, 212],
    neutral: [92, 104, 99],
    neutralSoft: [233, 234, 229],
    amber: [181, 112, 8],
    dark: [18, 32, 29],
    darkLine: [29, 48, 43],
    darkText: [190, 203, 197],
    darkMuted: [148, 166, 159],
    cream: [246, 242, 232]
  };

  let loadPromise = null;

  function loadJsPdf() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (loadPromise) return loadPromise;
    loadPromise = new Promise(function (resolve, reject) {
      function fail() {
        loadPromise = null;
        reject(new Error('The PDF library could not be loaded. Connect to the internet once and reload the page. After that, PDF export also works offline.'));
      }
      function finish() {
        if (window.jspdf && window.jspdf.jsPDF) {
          resolve(window.jspdf.jsPDF);
        } else {
          loadPromise = null;
          reject(new Error('The PDF library did not start correctly. Reload the page and try again.'));
        }
      }
      let existing = document.querySelector('script[data-jspdf]');
      if (existing && existing.dataset.loaded === '1') {
        finish();
        return;
      }
      if (existing) {
        existing.addEventListener('load', function () { existing.dataset.loaded = '1'; finish(); }, { once: true });
        existing.addEventListener('error', function () { existing.remove(); fail(); }, { once: true });
        return;
      }
      existing = document.createElement('script');
      existing.src = RO.JSPDF_CDN;
      existing.async = true;
      existing.dataset.jspdf = '1';
      existing.addEventListener('load', function () { existing.dataset.loaded = '1'; finish(); }, { once: true });
      existing.addEventListener('error', function () { existing.remove(); fail(); }, { once: true });
      document.head.appendChild(existing);
    });
    return loadPromise;
  }

  function pdfSafe(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/\u2026/g, '...')
      .replace(/\u2022/g, '-')
      .replace(/\u00b7/g, ' / ')
      .replace(/\u2192/g, ' to ')
      .replace(/\u00a0/g, ' ')
      .replace(/[^\x00-\xFF]/g, '?');
  }

  async function build(project) {
    const JsPDF = await loadJsPdf();
    const doc = new JsPDF({ unit: 'mm', format: 'a4', compress: true });
    const stats = RO.Store.getStats(project);
    const signoff = project.signoff;
    const generatedAt = new Date().toISOString();

    doc.setProperties({
      title: 'RobotIQ Handover Pack - ' + pdfSafe(project.customer),
      subject: 'AMR commissioning handover record for ' + pdfSafe(project.site),
      author: pdfSafe(project.engineer),
      creator: 'RobotIQ Handover Pack'
    });

    function setFont(size, style, color) {
      doc.setFont('helvetica', style || 'normal');
      doc.setFontSize(size);
      const c = color || C.ink;
      doc.setTextColor(c[0], c[1], c[2]);
    }

    function fill(color) { doc.setFillColor(color[0], color[1], color[2]); }
    function stroke(color) { doc.setDrawColor(color[0], color[1], color[2]); }

    function text(value, x, y, options) {
      const o = options || {};
      setFont(o.size || 9, o.style || 'normal', o.color || C.ink);
      doc.text(pdfSafe(value), x, y, { align: o.align || 'left', baseline: 'alphabetic' });
    }

    function wrap(value, maxWidth, size, style) {
      setFont(size || 9, style || 'normal', C.ink);
      return doc.splitTextToSize(pdfSafe(value), maxWidth);
    }

    function fitText(value, maxWidth, size, style) {
      setFont(size || 9, style || 'normal', C.ink);
      let s = pdfSafe(value);
      if (doc.getTextWidth(s) <= maxWidth) return s;
      while (s.length > 1 && doc.getTextWidth(s + '...') > maxWidth) s = s.slice(0, -1);
      return s.replace(/\s+$/, '') + '...';
    }

    function rule(x1, y, x2, color, width) {
      stroke(color || C.line);
      doc.setLineWidth(width || 0.25);
      doc.line(x1, y, x2, y);
    }

    function badge(label, x, y, background, foreground, options) {
      const o = options || {};
      const size = o.size || 6.6;
      setFont(size, 'bold', foreground);
      const labelSafe = pdfSafe(label).toUpperCase();
      const w = doc.getTextWidth(labelSafe) + (o.padX || 2.2) * 2;
      const h = o.height || 4.9;
      fill(background);
      doc.roundedRect(x, y, w, h, 1.1, 1.1, 'F');
      text(labelSafe, x + w / 2, y + h / 2 + size * 0.125, { size: size, style: 'bold', color: foreground, align: 'center' });
      return w;
    }

    function photoBox(photo, x, y, maxW, maxH) {
      if (!photo) return 0;
      const ratio = photo.h / photo.w;
      const w = maxW;
      const h = Math.min(maxH, w * ratio);
      const format = photo.data.indexOf('data:image/png') === 0 ? 'PNG' : 'JPEG';
      try {
        doc.addImage(photo.data, format, x, y, w, h);
      } catch (error) {
        fill(C.soft);
        doc.rect(x, y, w, h, 'F');
        text('Photo', x + w / 2, y + h / 2, { size: 7, color: C.muted, align: 'center' });
      }
      stroke(C.line);
      doc.setLineWidth(0.2);
      doc.rect(x, y, w, h, 'S');
      return h;
    }

    function drawRunningHeader() {
      fill(C.accent);
      doc.roundedRect(M, 12.2, 3.4, 3.4, 0.7, 0.7, 'F');
      text('RobotIQ', M + 5.2, 15.2, { size: 9, style: 'bold', color: C.ink });
      text('/  Handover Pack', M + 23.5, 15.2, { size: 8.2, color: C.muted });
      text(fitText(project.customer + '  /  ' + project.serial, 88, 8, 'normal'), RIGHT, 15.2, { size: 8, color: C.muted, align: 'right' });
      rule(M, 19.4, RIGHT, C.line, 0.25);
    }

    function newContentPage() {
      doc.addPage();
      drawRunningHeader();
      return TOP_AFTER_HEADER;
    }

    function startSection(kicker, title, subtitle) {
      doc.addPage();
      drawRunningHeader();
      text(kicker, M, 27.5, { size: 7.4, style: 'bold', color: C.accent });
      text(title, M, 37.5, { size: 20, style: 'bold', color: C.ink });
      if (subtitle) {
        const subLines = wrap(subtitle, CW, 8.8, 'normal');
        let sy = 45;
        subLines.slice(0, 2).forEach(function (line) {
          setFont(8.8, 'normal', C.muted);
          doc.text(line, M, sy);
          sy += 4.2;
        });
      }
      rule(M, 53, RIGHT, C.line, 0.3);
      return 59;
    }

    /* ---------------- Cover page ---------------- */

    function drawCover() {
      fill(C.paper);
      doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

      // Dark masthead with a light technical grid.
      fill(C.dark);
      doc.rect(0, 0, PAGE_W, 122, 'F');
      stroke(C.darkLine);
      doc.setLineWidth(0.16);
      for (let x = 16; x <= 208; x += 12) doc.line(x, 0, x, 122);
      for (let y = 10; y <= 122; y += 12) doc.line(0, y, PAGE_W, y);

      fill(C.accent);
      doc.roundedRect(M, 14.2, 10, 10, 2.2, 2.2, 'F');
      stroke(C.cream);
      doc.setLineWidth(0.75);
      doc.lines([[1.9, 0], [1.7, -3.6], [2.1, 0]], 18.6, 21.9, [1, 1], 'S');
      fill(C.cream);
      doc.circle(18.2, 22.4, 0.72, 'F');
      doc.circle(24.3, 18.3, 0.72, 'F');
      text('RobotIQ', 29.2, 22.1, { size: 13, style: 'bold', color: C.cream });
      text('HANDOVER PACK', RIGHT, 22.1, { size: 7.6, style: 'bold', color: C.darkMuted, align: 'right' });

      // Signed status pill.
      setFont(7.6, 'bold', C.white);
      const pillLabel = signoff ? 'SIGNED' : 'UNSIGNED';
      const pillW = doc.getTextWidth(pillLabel) + 11.5;
      fill(signoff ? C.ok : C.warn);
      doc.roundedRect(RIGHT - pillW, 30, pillW, 7, 3.5, 3.5, 'F');
      text(pillLabel, RIGHT - pillW / 2, 34.6, { size: 7.6, style: 'bold', color: C.white, align: 'center' });

      text('AMR COMMISSIONING RECORD', M, 49, { size: 7.8, style: 'bold', color: C.darkMuted });
      const titleSize = fitText('Handover Pack', 170, 35, 'bold');
      text(titleSize, M, 67, { size: 35, style: 'bold', color: C.cream });
      text(fitText(project.customer, 172, 18, 'normal'), M, 82.5, { size: 18, color: C.cream });
      text(fitText(project.site, 172, 10.5, 'normal'), M, 90.5, { size: 10.5, color: C.darkText });

      fill(C.accent);
      doc.rect(0, 122, PAGE_W, 1.5, 'F');

      text('PREPARED FOR', M, 138.5, { size: 7, style: 'bold', color: C.muted });
      text(fitText(project.customer, 172, 16, 'bold'), M, 147.2, { size: 16, style: 'bold', color: C.ink });
      text(fitText(project.site, 172, 10.4, 'normal'), M, 154.4, { size: 10.4, color: C.ink2 });

      const fields = [
        ['ROBOT MODEL', project.robotModel, 'SERIAL NUMBER', project.serial, true],
        ['COMMISSIONING DATE', RO.fmtDate(project.date), 'COMMISSIONING ENGINEER', project.engineer, false],
        ['SIGN-OFF DATE', signoff ? RO.fmtDate(signoff.date) : 'Not signed', 'SIGNED BY', signoff ? signoff.typedName : 'Not signed', false]
      ];
      let fy = 168;
      fields.forEach(function (row, index) {
        text(row[0], M, fy - 5.6, { size: 6.6, style: 'bold', color: C.muted });
        text(fitText(row[1], 82, 10.5, 'bold'), M, fy, { size: 10.5, style: 'bold', color: C.ink });
        text(row[2], 108, fy - 5.6, { size: 6.6, style: 'bold', color: C.muted });
        text(fitText(row[3], 86, 10.5, 'bold'), 108, fy, { size: 10.5, style: 'bold', color: C.ink });
        rule(M, fy + 4.7, RIGHT, C.line, index === fields.length - 1 ? 0.3 : 0.22);
        fy += 18;
      });

      // Headline numbers.
      const boxY = 224;
      const boxH = 28;
      const gap = 4;
      const boxW = (CW - gap * 3) / 4;
      const boxes = [
        { label: 'CHECKS COMPLETE', value: stats.percent + '%', sub: stats.answered + ' of ' + stats.total + ' answered', color: C.ink },
        { label: 'PASSED', value: String(stats.pass), sub: 'of ' + stats.total + ' checks', color: C.ok },
        { label: 'FAILED', value: String(stats.fail), sub: stats.na + ' marked N/A', color: stats.fail > 0 ? C.bad : C.ink },
        { label: 'OPEN ISSUES', value: String(stats.open), sub: stats.resolved + ' resolved', color: stats.open > 0 ? C.accentDark : C.ink }
      ];
      boxes.forEach(function (box, index) {
        const x = M + index * (boxW + gap);
        fill(C.surface);
        doc.roundedRect(x, boxY, boxW, boxH, 2, 2, 'F');
        stroke(C.line);
        doc.setLineWidth(0.25);
        doc.roundedRect(x, boxY, boxW, boxH, 2, 2, 'S');
        text(box.label, x + 3.2, boxY + 6.3, { size: 6, style: 'bold', color: C.muted });
        text(box.value, x + 3.2, boxY + 17.2, { size: 19, style: 'bold', color: box.color });
        text(box.sub, x + 3.2, boxY + 23.4, { size: 6.6, color: C.muted });
      });

      text('Inside: checklist results, issues log, settings record and customer sign-off.', M, 263.5, { size: 8.6, color: C.ink2 });
      setFont(7.4, 'normal', C.muted);
      const fp = signoff ? signoff.fingerprint : RO.Store.computeFingerprint(project);
      doc.text('Record fingerprint: ' + fp + '   /   Generated ' + RO.fmtDateTime(generatedAt), M, 270, {});
    }

    /* ---------------- Checklist ---------------- */

    function drawChecklist() {
      let y = startSection(
        'SECTION 01  /  FIELD CHECKS',
        'Commissioning checklist',
        stats.answered + ' of ' + stats.total + ' checks answered   /   ' + stats.pass + ' passed   /   ' + stats.fail + ' failed   /   ' + stats.na + ' not applicable'
      );

      const contentX = 37;
      const photoW = 28;

      function measureItem(item) {
        const rec = project.checklist[item.id] || {};
        const photo = rec.photo;
        const textW = RIGHT - contentX - (photo ? photoW + 4 : 0);
        const titleLines = wrap(item.title, textW, 9.2, 'bold');
        const noteLines = rec.notes ? wrap(rec.notes, textW, 8, 'normal') : [];
        const textH = titleLines.length * 4.25 + (noteLines.length ? 1.4 + noteLines.length * 3.65 : 0);
        const photoH = photo ? Math.min(23, photoW * photo.h / photo.w) : 0;
        const bodyH = Math.max(textH, photoH);
        return { rec: rec, photo: photo, textW: textW, titleLines: titleLines, noteLines: noteLines, photoH: photoH, rowH: bodyH + 8.2 };
      }

      function drawItem(item, m, top) {
        const rec = m.rec;
        const status = rec.result || 'none';
        let bg = C.neutralSoft;
        let fg = C.ink2;
        let label = 'OPEN';
        if (status === 'pass') { bg = C.ok; fg = C.white; label = 'PASS'; }
        if (status === 'fail') { bg = C.bad; fg = C.white; label = 'FAIL'; }
        if (status === 'na') { bg = C.neutral; fg = C.white; label = 'N/A'; }
        fill(bg);
        doc.roundedRect(M, top + 0.5, 16, 5.5, 1.2, 1.2, 'F');
        text(label, M + 8, top + 4.3, { size: 6.7, style: 'bold', color: fg, align: 'center' });
        text(item.code, M, top + 9.9, { size: 6.9, style: 'normal', color: C.muted });

        let ty = top + 4.1;
        m.titleLines.forEach(function (line) {
          setFont(9.2, 'bold', C.ink);
          doc.text(line, contentX, ty);
          ty += 4.25;
        });
        if (m.noteLines.length) {
          ty += 1.2;
          m.noteLines.forEach(function (line) {
            setFont(8, 'normal', C.ink2);
            doc.text(line, contentX, ty - 0.3);
            ty += 3.65;
          });
        }
        if (m.photo) {
          photoBox(m.photo, RIGHT - photoW, top + 0.8, photoW, 23);
        }
        rule(M, top + m.rowH - 1.4, RIGHT, C.lineSoft, 0.22);
      }

      RO.CHECKLIST.forEach(function (group) {
        const answered = group.items.filter(function (item) {
          const rec = project.checklist[item.id];
          return rec && rec.result;
        }).length;
        const firstMeasure = measureItem(group.items[0]);
        if (y + 14 + firstMeasure.rowH > BOTTOM) y = newContentPage();

        // Group header.
        fill(C.accent);
        doc.roundedRect(M, y - 0.8, 1.5, 9, 0.6, 0.6, 'F');
        text(group.num, M + 5, y + 5.6, { size: 11.5, style: 'bold', color: C.accent });
        text(group.title, M + 15.5, y + 5.6, { size: 12.5, style: 'bold', color: C.ink });
        text(answered + ' / ' + group.items.length + ' answered', RIGHT, y + 5.4, { size: 7.8, color: C.muted, align: 'right' });
        rule(M, y + 9.6, RIGHT, C.line, 0.3);
        y += 13.5;

        group.items.forEach(function (item, index) {
          const m = measureItem(item);
          if (y + m.rowH > BOTTOM) {
            y = newContentPage();
            text(group.title + '  (continued)', M, y + 2.5, { size: 10.5, style: 'bold', color: C.ink });
            rule(M, y + 6, RIGHT, C.line, 0.25);
            y += 9.5;
          }
          drawItem(item, m, y);
          y += m.rowH;
        });
        y += 5;
      });

      const customChecks = Array.isArray(project.customChecks) ? project.customChecks : [];
      if (customChecks.length) {
        const customAnswered = customChecks.filter(function (c) { return c && c.result; }).length;
        if (y + 14 > BOTTOM) y = newContentPage();
        fill(C.accent);
        doc.roundedRect(M, y - 0.8, 1.5, 9, 0.6, 0.6, 'F');
        text('C', M + 5, y + 5.6, { size: 11.5, style: 'bold', color: C.accent });
        text('Custom checks', M + 15.5, y + 5.6, { size: 12.5, style: 'bold', color: C.ink });
        text(customAnswered + ' / ' + customChecks.length + ' answered', RIGHT, y + 5.4, { size: 7.8, color: C.muted, align: 'right' });
        rule(M, y + 9.6, RIGHT, C.line, 0.3);
        y += 13.5;
        const contentX = 37;
        const photoW = 28;
        customChecks.forEach(function (item, index) {
          const photo = item.photo;
          const textW = RIGHT - contentX - (photo ? photoW + 4 : 0);
          const titleLines = wrap(item.title, textW, 9.2, 'bold');
          const noteLines = item.notes ? wrap(item.notes, textW, 8, 'normal') : [];
          const textH = titleLines.length * 4.25 + (noteLines.length ? 1.4 + noteLines.length * 3.65 : 0);
          const photoH = photo ? Math.min(23, photoW * photo.h / photo.w) : 0;
          const bodyH = Math.max(textH, photoH);
          const rowH = bodyH + 8.2;
          if (y + rowH > BOTTOM) y = newContentPage();
          const status = item.result || 'none';
          let bg = C.neutralSoft;
          let fg = C.ink2;
          let label = 'OPEN';
          if (status === 'pass') { bg = C.ok; fg = C.white; label = 'PASS'; }
          if (status === 'fail') { bg = C.bad; fg = C.white; label = 'FAIL'; }
          if (status === 'na') { bg = C.neutral; fg = C.white; label = 'N/A'; }
          fill(bg);
          doc.roundedRect(M, y + 0.5, 16, 5.5, 1.2, 1.2, 'F');
          text(label, M + 8, y + 4.3, { size: 6.7, style: 'bold', color: fg, align: 'center' });
          text('C' + (index + 1), M, y + 9.9, { size: 6.9, style: 'normal', color: C.muted });
          let ty = y + 4.1;
          titleLines.forEach(function (line) {
            setFont(9.2, 'bold', C.ink);
            doc.text(line, contentX, ty);
            ty += 4.25;
          });
          if (noteLines.length) {
            ty += 1.2;
            noteLines.forEach(function (line) {
              setFont(8, 'normal', C.ink2);
              doc.text(line, contentX, ty - 0.3);
              ty += 3.65;
            });
          }
          if (photo) photoBox(photo, RIGHT - photoW, y + 0.8, photoW, 23);
          rule(M, y + rowH - 1.4, RIGHT, C.lineSoft, 0.22);
          y += rowH;
        });
        y += 5;
      }
    }

    /* ---------------- Issues ---------------- */

    function severityColors(severity) {
      if (severity === 'critical') return { bg: C.bad, fg: C.white };
      if (severity === 'minor') return { bg: C.warnSoft, fg: C.warn };
      return { bg: C.accent, fg: C.white };
    }

    function drawIssues() {
      const openCount = stats.open;
      let y = startSection(
        'SECTION 02  /  ISSUES LOG',
        'Issues log',
        openCount + ' open   /   ' + stats.resolved + ' resolved   /   ' + stats.openBy.critical + ' critical open' + (signoff ? '   /   open issues accepted at sign-off are marked' : '')
      );

      if (!project.issues.length) {
        fill(C.soft);
        doc.roundedRect(M, y, CW, 24, 2.5, 2.5, 'F');
        text('No issues were logged for this project.', M + 5, y + 10, { size: 10.5, style: 'bold', color: C.ink });
        text('Every check passed or was marked N/A.', M + 5, y + 16.5, { size: 8.6, color: C.muted });
        return;
      }

      const acceptedIds = signoff ? signoff.acceptedIssueIds || [] : [];
      const severityRank = { critical: 0, major: 1, minor: 2 };
      const ordered = project.issues.slice().sort(function (a, b) {
        const aOpen = RO.Store.isOpenIssue(a) ? 0 : 1;
        const bOpen = RO.Store.isOpenIssue(b) ? 0 : 1;
        if (aOpen !== bOpen) return aOpen - bOpen;
        if (aOpen === 0 && severityRank[a.severity] !== severityRank[b.severity]) return severityRank[a.severity] - severityRank[b.severity];
        return 0;
      });

      const cardX = M;
      const cardW = CW;
      const textLeft = M + 6.5;

      ordered.forEach(function (issue) {
        const isOpen = RO.Store.isOpenIssue(issue);
        const accepted = isOpen && acceptedIds.indexOf(issue.id) !== -1;
        const photoW = 31;
        const textW = RIGHT - textLeft - (issue.photo ? photoW + 5 : 0) - 2;
        const titleLines = wrap(issue.title, textW, 10.6, 'bold');
        let meta = 'Owner: ' + issue.owner + '   /   Raised: ' + RO.fmtDateTime(issue.createdAt);
        if (issue.resolvedAt) meta += '   /   Resolved: ' + RO.fmtDateTime(issue.resolvedAt);
        if (issue.dueDate) meta += '   /   Target: ' + RO.fmtDate(issue.dueDate) + (RO.Store.isIssueOverdue(issue) ? ' (overdue)' : '');
        const source = issue.fromChecklist ? RO.Store.checkRef(project, issue.fromChecklist) : null;
        if (source) meta += '   /   Source: ' + source.code;
        const metaLines = wrap(meta, textW, 7.9, 'normal');
        const descLines = issue.description ? wrap(issue.description, textW, 8.7, 'normal') : [];
        const resLines = issue.resolutionNote ? wrap('Resolution: ' + issue.resolutionNote, textW, 8.4, 'normal') : [];
        const photoH = issue.photo ? Math.min(27, photoW * issue.photo.h / issue.photo.w) : 0;
        const bodyTop = 11.6;
        let textH = bodyTop + titleLines.length * 4.9 + 1.0 + metaLines.length * 3.75;
        if (descLines.length) textH += 2.0 + descLines.length * 4.15;
        if (resLines.length) textH += 2.1 + resLines.length * 4.0;
        const cardH = Math.max(textH, photoH + 5.5) + 6.2;

        if (y + cardH > BOTTOM) y = newContentPage();
        const top = y;

        fill(C.soft);
        doc.rect(cardX, top, cardW, cardH, 'F');
        const sc = severityColors(issue.severity);
        fill(sc.bg === C.warnSoft ? C.amber : sc.bg);
        doc.rect(cardX, top, 1.6, cardH, 'F');

        // Top row: reference, badges.
        const rowY = top + 5.3;
        const ref = RO.shortIssueRef(issue);
        text(ref, textLeft, rowY + 0.3, { size: 7.2, style: 'bold', color: C.muted });
        setFont(7.2, 'bold', C.muted);
        let bx = textLeft + doc.getTextWidth(ref) + 3;
        bx += badge(RO.SEVERITY_MAP[issue.severity].label, bx, top + 1.5, sc.bg, sc.fg) + 1.6;
        const stColor = issue.status === 'resolved'
          ? { bg: C.okSoft, fg: C.ok }
          : { bg: C.white, fg: C.ink2 };
        bx += badge(RO.STATUS_MAP[issue.status].label, bx, top + 1.5, stColor.bg, stColor.fg) + 1.6;
        if (accepted) badge('Accepted at sign-off', bx, top + 1.5, C.ok, C.white);

        let ty = top + bodyTop + 3.2;
        titleLines.forEach(function (line) {
          setFont(10.6, 'bold', C.ink);
          doc.text(line, textLeft, ty);
          ty += 4.9;
        });
        ty += 0.4;
        metaLines.forEach(function (line) {
          setFont(7.9, 'normal', C.muted);
          doc.text(line, textLeft, ty);
          ty += 3.75;
        });
        if (descLines.length) {
          ty += 1.8;
          descLines.forEach(function (line) {
            setFont(8.7, 'normal', C.ink2);
            doc.text(line, textLeft, ty);
            ty += 4.15;
          });
        }
        if (resLines.length) {
          ty += 1.8;
          resLines.forEach(function (line, index) {
            setFont(8.4, index === 0 ? 'bold' : 'normal', C.ok);
            doc.text(line, textLeft, ty);
            ty += 4.0;
          });
        }
        if (issue.photo) photoBox(issue.photo, RIGHT - photoW - 2, top + 3, photoW, 27);

        y += cardH + 4;
      });
    }

    /* ---------------- Settings ---------------- */

    function drawSettings() {
      let y = startSection(
        'SECTION 03  /  SETTINGS RECORD',
        'Settings record',
        stats.settingsRecorded + ' of ' + RO.SETTINGS.length + ' key robot settings recorded. Each value shows who changed it and when.'
      );

      const cols = [
        { key: 'setting', label: 'SETTING', w: 35 },
        { key: 'value', label: 'VALUE', w: 39 },
        { key: 'by', label: 'CHANGED BY', w: 37 },
        { key: 'date', label: 'DATE', w: 23 },
        { key: 'note', label: 'NOTE', w: 44 }
      ];
      const padX = 2.2;

      function drawTableHeader(top) {
        fill(C.dark);
        doc.rect(M, top, CW, 8, 'F');
        let x = M;
        cols.forEach(function (col) {
          text(col.label, x + padX, top + 5.2, { size: 6.7, style: 'bold', color: C.cream });
          x += col.w;
        });
        return top + 8;
      }

      y = drawTableHeader(y);

      RO.SETTINGS.forEach(function (def, index) {
        const rec = project.settings[def.id] || {};
        const value = rec.value ? rec.value + (def.unit ? ' ' + def.unit : '') : 'Not recorded';
        const valueSize = rec.value ? (value.length > 19 ? 8.2 : value.length > 14 ? 8.7 : 9.4) : 8.4;
        const cellSizes = { setting: 8.7, value: valueSize, by: 8.2, date: 8.2, note: 7.7 };
        const cells = {
          setting: wrap(def.label, cols[0].w - padX * 2, 8.7, 'bold'),
          value: wrap(value, cols[1].w - padX * 2, valueSize, rec.value ? 'bold' : 'normal'),
          by: wrap(rec.changedBy || '-', cols[2].w - padX * 2, 8.2, 'normal'),
          date: wrap(rec.changedAt ? RO.fmtDate(rec.changedAt) : '-', cols[3].w - padX * 2, 8.2, 'normal'),
          note: wrap(rec.note || '-', cols[4].w - padX * 2, 7.7, 'normal')
        };
        const lineCount = Math.max(cells.setting.length, cells.value.length, cells.by.length, cells.date.length, cells.note.length);
        const rowH = lineCount * 3.9 + 4.2;
        if (y + rowH > BOTTOM) y = drawTableHeader(newContentPage());
        if (index % 2 === 1) {
          fill(C.soft);
          doc.rect(M, y, CW, rowH, 'F');
        }
        const cellY = y + 4.8;
        const cellLineH = 3.9;
        let x = M;
        cols.forEach(function (col) {
          const lines = cells[col.key];
          lines.forEach(function (line, li) {
            let style = 'normal';
            let size = cellSizes[col.key];
            let color = C.ink2;
            if (col.key === 'setting') { style = 'bold'; color = C.ink; }
            if (col.key === 'value') { style = rec.value ? 'bold' : 'normal'; color = rec.value ? C.ink : C.muted; }
            if (col.key === 'date' || col.key === 'by') { color = rec.value ? C.ink2 : C.muted; }
            setFont(size, style, color);
            doc.text(line, x + padX, cellY + li * cellLineH);
          });
          x += col.w;
        });
        rule(M, y + rowH, RIGHT, C.lineSoft, 0.22);
        y += rowH;
      });

      y += 10;
      const historyRows = [];
      RO.SETTINGS.forEach(function (def) {
        const rec = project.settings[def.id] || {};
        (rec.history || []).forEach(function (h) { historyRows.push({ def: def, h: h }); });
      });

      if (y + 16 > BOTTOM) y = newContentPage();
      text('Change history', M, y, { size: 12, style: 'bold', color: C.ink });
      text(fitText('Changes recorded after the first value for each setting.', 110, 8.2, 'normal'), M, y + 5.4, { size: 8.2, color: C.muted });
      y += 11.5;
      if (!historyRows.length) {
        text('No changes were recorded after the first value.', M, y, { size: 8.6, color: C.muted });
        return;
      }
      historyRows.forEach(function (row) {
        const unit = row.def.unit ? ' ' + row.def.unit : '';
        const change = row.def.label + ': ' + (row.h.from ? row.h.from + unit : '(blank)') + '  to  ' + row.h.to + unit;
        const meta = row.h.changedBy + '   /   ' + RO.fmtDate(row.h.changedAt, 'Date not set') + (row.h.note ? '   /   ' + row.h.note : '');
        const changeLines = wrap(change, CW - 6, 8.4, 'bold');
        const metaLines = wrap(meta, CW - 6, 8.2, 'normal');
        const blockH = changeLines.length * 3.95 + metaLines.length * 3.8 + 3.2;
        if (y + blockH > BOTTOM) y = newContentPage();
        fill(C.accent);
        doc.roundedRect(M + 0.3, y - 2.2, 1.5, 1.5, 0.4, 0.4, 'F');
        changeLines.forEach(function (line) {
          setFont(8.4, 'bold', C.ink);
          doc.text(line, M + 4.5, y);
          y += 3.95;
        });
        metaLines.forEach(function (line) {
          setFont(8.2, 'normal', C.ink2);
          doc.text(line, M + 4.5, y);
          y += 3.8;
        });
        y += 3.2;
      });
    }

    /* ---------------- Sign-off ---------------- */

    function drawSignoff() {
      let y = startSection(
        'SECTION 04  /  ACCEPTANCE',
        'Customer sign-off',
        'Customer acceptance of the completed checks and any open issues listed below.'
      );

      if (!signoff) {
        fill(C.warnSoft);
        doc.roundedRect(M, y, CW, 22, 2.5, 2.5, 'F');
        text('This project is not signed.', M + 5, y + 9, { size: 11, style: 'bold', color: C.warn });
        text('A current customer signature is needed before a handover pack can be issued.', M + 5, y + 15.5, { size: 8.6, color: C.ink2 });
        return;
      }

      // Signed banner.
      fill(C.okSoft);
      doc.roundedRect(M, y, CW, 15, 2.5, 2.5, 'F');
      fill(C.ok);
      doc.circle(M + 8.5, y + 7.5, 3.6, 'F');
      stroke(C.white);
      doc.setLineWidth(0.65);
      doc.lines([[-1.7, 0.1], [1.1, 1.5], [2.4, -2.8]], M + 7.2, y + 7.9, [1, 1], 'S');
      text('SIGNED', M + 15.5, y + 6.4, { size: 8.2, style: 'bold', color: C.ok });
      text('Recorded ' + RO.fmtDateTime(signoff.signedAt), M + 15.5, y + 11.3, { size: 8.2, color: C.ink2 });
      const currentLabel = RO.Store.isSignoffCurrent(project) ? 'CURRENT SIGNATURE' : 'OUT OF DATE';
      text(currentLabel, RIGHT - 5, y + 9, { size: 6.8, style: 'bold', color: RO.Store.isSignoffCurrent(project) ? C.ok : C.bad, align: 'right' });
      y += 23;

      // Facts on the left, signature on the right.
      const facts = [
        ['CUSTOMER', signoff.customerName],
        ['SIGNED BY (TYPED NAME)', signoff.typedName],
        ['SIGN-OFF DATE', RO.fmtDate(signoff.date)],
        ['RECORDED ON SITE', RO.fmtDateTime(signoff.signedAt)]
      ];
      let factY = y + 5.2;
      facts.forEach(function (fact) {
        text(fact[0], M, factY, { size: 6.6, style: 'bold', color: C.muted });
        text(fitText(fact[1], 82, 10.6, 'bold'), M, factY + 6, { size: 10.6, style: 'bold', color: C.ink });
        factY += 15.2;
      });

      const sigX = 108;
      const sigW = RIGHT - sigX;
      const sigTop = y;
      fill(C.surface);
      doc.roundedRect(sigX, sigTop, sigW, 45, 2.5, 2.5, 'F');
      stroke(C.line);
      doc.setLineWidth(0.25);
      doc.roundedRect(sigX, sigTop, sigW, 45, 2.5, 2.5, 'S');
      text('CUSTOMER SIGNATURE', sigX + 4, sigTop + 6.2, { size: 6.6, style: 'bold', color: C.muted });
      try {
        doc.addImage(signoff.signature, 'PNG', sigX + 5.5, sigTop + 8.5, 76, 26);
      } catch (error) { /* leave the box empty if the signature image cannot be drawn */ }
      rule(sigX + 4, sigTop + 33, RIGHT - 4, C.line, 0.3);
      text(fitText(signoff.typedName + '  /  ' + signoff.customerName, sigW - 8, 7.9, 'normal'), sigX + 4, sigTop + 38, { size: 7.9, color: C.ink2 });
      text('Authorised signatory', sigX + 4, sigTop + 42.2, { size: 7.2, color: C.muted });

      y = Math.max(factY + 1, sigTop + 53);

      // Accepted open issues.
      const accepted = (signoff.acceptedIssueIds || []).map(function (id) {
        return project.issues.find(function (issue) { return issue.id === id; });
      }).filter(Boolean);
      const sortRank = { critical: 0, major: 1, minor: 2 };
      accepted.sort(function (a, b) { return (sortRank[a.severity] || 1) - (sortRank[b.severity] || 1); });

      function ensureSpace(height, continuationLabel) {
        if (y + height > BOTTOM) {
          y = newContentPage();
          if (continuationLabel) {
            text(continuationLabel, M, y + 2, { size: 11, style: 'bold', color: C.ink });
            y += 8;
          }
        }
      }

      ensureSpace(22, 'Customer sign-off  (continued)');
      text('Open issues accepted at sign-off', M, y, { size: 11.5, style: 'bold', color: C.ink });
      const acceptedCount = accepted.length;
      text(acceptedCount ? acceptedCount + ' open ' + (acceptedCount === 1 ? 'issue' : 'issues') + ' accepted by the customer' : 'No open issues', M, y + 5.5, { size: 8.3, color: C.muted });
      y += 11.5;

      if (!accepted.length) {
        fill(C.okSoft);
        doc.roundedRect(M, y, CW, 12, 2.2, 2.2, 'F');
        text('No open issues were accepted at sign-off. All issues are resolved.', M + 4.5, y + 7.5, { size: 8.8, color: C.ok });
        y += 18;
      } else {
        accepted.forEach(function (issue) {
          const textW = RIGHT - (M + 27) - 3;
          const titleLines = wrap(issue.title, textW, 9.1, 'bold');
          const meta = RO.shortIssueRef(issue) + '   /   Owner: ' + issue.owner;
          const itemH = titleLines.length * 4.2 + 3.6 + 6.5;
          ensureSpace(itemH, 'Customer sign-off  (continued)');
          const sc = severityColors(issue.severity);
          fill(C.soft);
          doc.rect(M, y, CW, itemH, 'F');
          badge(RO.SEVERITY_MAP[issue.severity].label, M + 3, y + 3, sc.bg, sc.fg);
          let ty = y + 6.4;
          titleLines.forEach(function (line) {
            setFont(9.1, 'bold', C.ink);
            doc.text(line, M + 27, ty);
            ty += 4.2;
          });
          setFont(7.7, 'normal', C.muted);
          doc.text(pdfSafe(meta), M + 27, ty - 0.3);
          y += itemH + 2.5;
        });
        y += 5;
      }

      // Customer note.
      if (signoff.note) {
        const noteLines = wrap(signoff.note, CW - 9, 8.8, 'normal');
        const boxH = noteLines.length * 4.1 + 9;
        ensureSpace(boxH + 14, 'Customer sign-off  (continued)');
        text('Customer note', M, y, { size: 11, style: 'bold', color: C.ink });
        y += 4.2;
        fill(C.soft);
        doc.roundedRect(M, y, CW, boxH, 2.2, 2.2, 'F');
        fill(C.accent);
        doc.rect(M, y, 1.5, boxH, 'F');
        let ny = y + 5.8;
        noteLines.forEach(function (line) {
          setFont(8.8, 'normal', C.ink2);
          doc.text(line, M + 5, ny);
          ny += 4.1;
        });
        y += boxH + 8;
      }

      // Earlier sign-offs (kept for the record).
      const history = Array.isArray(project.signoffHistory) ? project.signoffHistory.slice().reverse() : [];
      if (history.length) {
        ensureSpace(22, 'Customer sign-off  (continued)');
        text('Earlier sign-offs', M, y, { size: 11.5, style: 'bold', color: C.ink });
        text('Kept for the record. Not current.', M, y + 5.5, { size: 8.3, color: C.muted });
        y += 11.5;
        history.forEach(function (entry) {
          const hasSig = !!entry.signature;
          const textW = CW - 8 - (hasSig ? 42 : 0);
          const head = entry.typedName + '  (' + entry.customerName + ')';
          const meta = 'Sign-off date ' + RO.fmtDate(entry.date) + '  /  Recorded ' + RO.fmtDateTime(entry.signedAt) + '  /  ' + (entry.reason === 'cleared' ? 'Cleared' : 'Replaced by a newer sign-off') + (entry.endedAt ? ' on ' + RO.fmtDateTime(entry.endedAt) : '');
          const metaLines = wrap(meta, textW, 7.6, 'normal');
          const acceptedText = entry.accepted && entry.accepted.length
            ? 'Accepted at that sign-off: ' + entry.accepted.map(function (item) { return (item.ref ? item.ref + ' ' : '') + item.title; }).join('; ')
            : '';
          const acceptedLines = acceptedText ? wrap(acceptedText, textW, 7.6, 'normal') : [];
          const itemH = Math.max(9.4 + metaLines.length * 3.6 + acceptedLines.length * 3.6 + 3.4, hasSig ? 21 : 0);
          ensureSpace(itemH + 2, 'Customer sign-off  (continued)');
          fill(C.soft);
          doc.rect(M, y, CW, itemH, 'F');
          text(fitText(head, textW, 9, 'bold'), M + 4, y + 5.4, { size: 9, style: 'bold', color: C.ink });
          let hy = y + 9.4;
          metaLines.forEach(function (line) { setFont(7.6, 'normal', C.muted); doc.text(line, M + 4, hy); hy += 3.6; });
          acceptedLines.forEach(function (line) { setFont(7.6, 'normal', C.ink2); doc.text(line, M + 4, hy); hy += 3.6; });
          if (hasSig) {
            const imgW = 36;
            const imgH = 15;
            const ix = RIGHT - 4 - imgW;
            const iy = y + (itemH - imgH) / 2;
            fill(C.white);
            doc.roundedRect(ix, iy, imgW, imgH, 1.2, 1.2, 'F');
            stroke(C.line);
            doc.setLineWidth(0.22);
            doc.roundedRect(ix, iy, imgW, imgH, 1.2, 1.2, 'S');
            try {
              doc.addImage(entry.signature, 'PNG', ix + 1.5, iy + 1, imgW - 3, imgH - 2);
            } catch (error) { /* keep the empty box if the image cannot be drawn */ }
          }
          y += itemH + 2.5;
        });
        y += 5;
      }

      // Proof block.
      ensureSpace(28, 'Customer sign-off  (continued)');
      fill(C.neutralSoft);
      doc.roundedRect(M, y, CW, 22, 2.2, 2.2, 'F');
      text('RECORD FINGERPRINT', M + 4, y + 6.3, { size: 6.4, style: 'bold', color: C.muted });
      setFont(8.4, 'bold', C.ink);
      doc.setFont('courier', 'bold');
      doc.setFontSize(8.6);
      doc.text(signoff.fingerprint, M + 4, y + 12);
      setFont(7.7, 'normal', C.muted);
      doc.text('Signed copy for ' + pdfSafe(project.customer) + '. Fingerprint changes if the project data changes, so a later edit needs a new signature.', M + 4, y + 18, { maxWidth: CW - 8 });
    }

    /* ---------------- Build and number pages ---------------- */

    drawCover();
    drawChecklist();
    drawIssues();
    drawSettings();
    drawSignoff();

    const totalPages = doc.getNumberOfPages();
    for (let page = 1; page <= totalPages; page += 1) {
      doc.setPage(page);
      rule(M, 281.5, RIGHT, page === 1 ? C.line : C.line, 0.25);
      if (page === 1) {
        text('Generated from the project record on ' + RO.fmtDateTime(generatedAt) + ' on this device.', M, 286.5, { size: 7.4, color: C.muted });
      } else {
        text(fitText(project.customer + '  /  ' + project.serial + '  /  ' + project.robotModel, 130, 7.4, 'normal'), M, 286.5, { size: 7.4, color: C.muted });
      }
      text('Page ' + page + ' of ' + totalPages, RIGHT, 286.5, { size: 7.4, style: 'bold', color: C.muted, align: 'right' });
    }

    doc.setPage(1);
    return doc;
  }

  async function exportFile(project) {
    const doc = await build(project);
    const blob = doc.output('blob');
    const filename = 'RobotIQ-Handover-' + RO.slugify(project.customer) + '-' + RO.slugify(project.serial) + '-' + RO.todayISO() + '.pdf';
    return { blob: blob, filename: filename, pages: doc.getNumberOfPages() };
  }

  RO.Pdf = {
    preload: function () { return loadJsPdf().catch(function () { return null; }); },
    build: build,
    exportFile: exportFile,
    pdfSafe: pdfSafe
  };
})();
