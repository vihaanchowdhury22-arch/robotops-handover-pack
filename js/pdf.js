/* Attest Handover Report - PDF generator (uses jsPDF from a CDN). */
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
    ink: [27, 36, 48],
    ink2: [61, 72, 86],
    muted: [103, 113, 126],
    softMuted: [150, 160, 172],
    line: [216, 209, 193],
    lineSoft: [233, 228, 216],
    paper: [246, 242, 231],
    surface: [255, 253, 247],
    soft: [249, 246, 238],
    white: [255, 255, 255],
    accent: [31, 53, 80],
    accentDark: [20, 36, 58],
    accentSoft: [230, 235, 240],
    ok: [31, 92, 72],
    okSoft: [227, 239, 233],
    bad: [168, 50, 42],
    badSoft: [246, 226, 223],
    warn: [148, 98, 0],
    warnSoft: [248, 238, 212],
    neutral: [92, 103, 115],
    neutralSoft: [233, 232, 225],
    amber: [181, 112, 8],
    dark: [20, 28, 38],
    darkLine: [35, 47, 62],
    darkText: [200, 207, 216],
    darkMuted: [150, 163, 178],
    cream: [246, 242, 231]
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
      title: 'Attest Handover Report - ' + pdfSafe(project.customer),
      subject: 'AMR commissioning handover record for ' + pdfSafe(project.site),
      author: pdfSafe(project.engineer),
      creator: 'Attest Handover Report'
    });

    function setFont(size, style, color) {
      const family = size >= 11.5 ? 'times' : 'helvetica';
      doc.setFont(family, style || 'normal');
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
      fill(C.ok);
      doc.circle(M + 1.7, 14.2, 1.7, 'F');
      stroke(C.cream);
      doc.setLineWidth(0.25);
      doc.circle(M + 1.7, 14.2, 1.25, 'S');
      stroke(C.cream);
      doc.setLineWidth(0.35);
      doc.line(M + 1.05, 15.0, M + 1.7, 13.4);
      doc.line(M + 1.7, 13.4, M + 2.35, 15.0);
      doc.line(M + 1.3, 14.4, M + 2.1, 14.4);
      text('Attest', M + 5.2, 15.2, { size: 9, style: 'bold', color: C.ink });
      setFont(9, 'bold', C.ink);
      const brandW = doc.getTextWidth('Attest');
      text('/  Handover Report', M + 8.4 + brandW, 15.2, { size: 8.2, color: C.muted });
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

      // Dark masthead.
      fill(C.dark);
      doc.rect(0, 0, PAGE_W, 122, 'F');

      // Seal mark.
      fill(C.ok);
      doc.circle(M + 5, 19.2, 5, 'F');
      stroke(C.cream);
      doc.setLineWidth(0.35);
      doc.circle(M + 5, 19.2, 3.7, 'S');
      stroke(C.cream);
      doc.setLineWidth(0.8);
      doc.line(M + 3.1, 21.5, M + 5, 16.9);
      doc.line(M + 5, 16.9, M + 6.9, 21.5);
      doc.line(M + 3.8, 19.8, M + 6.2, 19.8);
      text('Attest', M + 12.5, 20.6, { size: 15, style: 'bold', color: C.cream });
      text('Sign off with evidence.', M + 12.7, 26.2, { size: 8.2, color: C.darkText });
      text('HANDOVER REPORT', RIGHT, 22.1, { size: 7.6, style: 'bold', color: C.darkMuted, align: 'right' });

      // Signed status stamp.
      const pillLabel = signoff ? 'SIGNED' : 'UNSIGNED';
      const stampColor = signoff ? C.ok : C.warn;
      setFont(7.6, 'bold', stampColor);
      const pillW = doc.getTextWidth(pillLabel) + 13;
      stroke(stampColor);
      doc.setLineWidth(0.5);
      doc.rect(RIGHT - pillW, 29, pillW, 8.4, 'S');
      doc.setLineWidth(0.2);
      doc.rect(RIGHT - pillW + 1, 30, pillW - 2, 6.4, 'S');
      text(pillLabel, RIGHT - pillW / 2, 34.5, { size: 7.6, style: 'bold', color: stampColor, align: 'center' });

      text('AMR COMMISSIONING RECORD', M, 49, { size: 7.8, style: 'bold', color: C.darkMuted });
      const titleSize = fitText('Attest Handover Report', 172, 32, 'bold');
      text(titleSize, M, 67, { size: 32, style: 'bold', color: C.cream });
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

      text('Inside: checklist results, measured results, issues log, settings record and customer sign-off.', M, 261.5, { size: 8.6, color: C.ink2 });
      const fp = signoff ? signoff.fingerprint : RO.Store.computeFingerprint(project);
      const recordId = signoff && signoff.recordId ? signoff.recordId : 'Not assigned';
      const recordHash = signoff && signoff.sha256 ? signoff.sha256 : 'Not available until sign-off';
      const verifyCode = signoff && signoff.sha256 ? RO.Store.verificationCode(signoff.sha256) : '';
      text('Record ID: ' + recordId + '   /   Record fingerprint: ' + fp, M, 267.6, { size: 7.4, color: C.muted });
      doc.setFont('courier', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(C.muted[0], C.muted[1], C.muted[2]);
      doc.text(pdfSafe('SHA-256: ' + recordHash + '   /   Verification code: ' + (verifyCode || 'Not available')), M, 272.4);
      text('Verification code = first 16 characters of the record hash. It checks consistency with the hash, not who created the record.', M, 276.4, { size: 6.2, color: C.muted });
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
        const stds = Array.isArray(item.standards) ? item.standards : [];
        const stdH = stds.length ? stds.length * 3.7 : 0;
        return { rec: rec, photo: photo, textW: textW, titleLines: titleLines, noteLines: noteLines, photoH: photoH, stds: stds, stdH: stdH, rowH: bodyH + 8.2 + stdH };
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
        if (m.stds.length) {
          let sy = top + 13.6;
          m.stds.forEach(function (std) {
            text(std, M, sy, { size: 5.8, style: 'bold', color: C.accentDark });
            sy += 3.7;
          });
        }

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

    /* ---------------- Measured results ---------------- */

    function drawResults() {
      const res = RO.Store.computeResults(project);
      const outcome = res.overall === 'pass' ? 'PASS' : (res.overall === 'fail' ? 'FAIL' : 'NOT READY');
      const outcomeColor = res.overall === 'pass' ? C.ok : (res.overall === 'fail' ? C.bad : C.warn);
      const outcomeSoft = res.overall === 'pass' ? C.okSoft : (res.overall === 'fail' ? C.badSoft : C.warnSoft);
      let y = startSection(
        'SECTION 02  /  MEASURED RESULTS',
        'Measured acceptance results',
        res.runCount + ' test ' + (res.runCount === 1 ? 'run' : 'runs') + ' recorded against per-project acceptance targets.'
      );

      function n(value, digits) {
        if (value === null || value === undefined || !isFinite(Number(value))) return '-';
        const f = Math.pow(10, digits === undefined ? 2 : digits);
        return String(Math.round(Number(value) * f) / f);
      }

      fill(outcomeSoft);
      doc.roundedRect(M, y, CW, 26, 3, 3, 'F');
      fill(outcomeColor);
      doc.roundedRect(M + 5, y + 5, 44, 16, 2.5, 2.5, 'F');
      text(outcome, M + 27, y + 16.2, { size: outcome.length > 5 ? 10 : 15, style: 'bold', color: C.white, align: 'center' });
      let verdict = 'All acceptance targets are met.';
      if (res.overall === 'fail') verdict = 'One or more acceptance targets are not met.';
      else if (res.overall !== 'pass') {
        if (!res.runCount) verdict = 'No test runs recorded yet.';
        else if (res.missing.length) verdict = 'Some acceptance targets are missing.';
        else if (res.targets.minRuns !== null && res.runCount < res.targets.minRuns) verdict = 'Not enough runs recorded to decide acceptance.';
        else verdict = 'Some acceptance targets are missing.';
      }
      text(verdict, M + 54, y + 11.2, { size: 11, style: 'bold', color: C.ink });
      const targetLine = 'Targets: cycle time <= ' + (res.targets.cycleTime === null ? 'not set' : n(res.targets.cycleTime, 1) + ' s')
        + '   /   success rate >= ' + (res.targets.minSuccessRate === null ? 'not set' : n(res.targets.minSuccessRate, 1) + '%')
        + '   /   interventions <= ' + (res.targets.maxInterventionsPerHour === null ? 'not set' : n(res.targets.maxInterventionsPerHour, 1) + ' per hour')
        + '   /   runs >= ' + (res.targets.minRuns === null ? 'not set' : String(res.targets.minRuns));
      text(fitText(targetLine, CW - 58, 7.4, 'normal'), M + 54, y + 17.6, { size: 7.4, color: C.ink2 });
      y += 33;

      const boxes = [
        { label: 'RUNS RECORDED', value: String(res.runCount), sub: res.targets.minRuns === null ? 'Minimum not set' : 'Minimum ' + res.targets.minRuns },
        { label: 'MEAN CYCLE TIME', value: res.mean === null ? '-' : n(res.mean) + ' s', sub: res.targets.cycleTime === null ? 'Target not set' : 'Target ' + n(res.targets.cycleTime, 1) + ' s' },
        { label: 'MEDIAN CYCLE TIME', value: res.median === null ? '-' : n(res.median) + ' s', sub: res.targets.cycleTime === null ? 'Target not set' : 'Target ' + n(res.targets.cycleTime, 1) + ' s' },
        { label: 'SUCCESS RATE', value: res.successRate === null ? '-' : n(res.successRate, 1) + '%', sub: res.targets.minSuccessRate === null ? 'Minimum not set' : 'Minimum ' + n(res.targets.minSuccessRate, 1) + '%' },
        { label: 'INTERVENTIONS / HOUR', value: res.interventionsPerHour === null ? '-' : n(res.interventionsPerHour) + ' / h', sub: res.totalInterventions + ' in total' },
        { label: 'TOTAL RUN TIME', value: res.runCount ? n(res.totalSeconds, 1) + ' s' : '-', sub: res.runCount ? 'Sum of actual times' : 'No runs yet' },
        { label: 'TOTAL INTERVENTIONS', value: String(res.totalInterventions), sub: 'Human interventions' },
        { label: 'TARGET CYCLE TIME', value: res.targets.cycleTime === null ? 'Not set' : n(res.targets.cycleTime, 1) + ' s', sub: 'Seconds per mission' }
      ];
      const boxGap = 4;
      const boxW = (CW - boxGap * 3) / 4;
      const boxH = 25;
      for (let row = 0; row < 2; row += 1) {
        for (let col = 0; col < 4; col += 1) {
          const box = boxes[row * 4 + col];
          const x = M + col * (boxW + boxGap);
          const by = y + row * (boxH + 4);
          fill(C.surface);
          doc.roundedRect(x, by, boxW, boxH, 2, 2, 'F');
          stroke(C.line);
          doc.setLineWidth(0.25);
          doc.roundedRect(x, by, boxW, boxH, 2, 2, 'S');
          text(box.label, x + 3, by + 5.6, { size: 5.6, style: 'bold', color: C.muted });
          text(fitText(box.value, boxW - 6, 14, 'bold'), x + 3, by + 14.4, { size: 14, style: 'bold', color: C.ink });
          text(fitText(box.sub, boxW - 6, 6.2, 'normal'), x + 3, by + 20.6, { size: 6.2, color: C.muted });
        }
      }
      y += boxH * 2 + 4 + 12;

      if (res.successCaution && res.overall === 'pass') {
        const cautionText = 'Small-sample caution: ' + res.passed + ' of ' + res.runCount + ' runs pass (' + n(res.successRate, 1) + '%), but the 95% lower confidence bound is ' + n(res.successLower95, 1) + '%, below the ' + n(res.targets.minSuccessRate, 1) + '% target. The PASS uses the point estimate. Sign-off with PASS is blocked until more runs raise the lower bound to the target.';
        const cautionLines = wrap(cautionText, CW - 8, 8.2, 'normal');
        const cautionH = cautionLines.length * 3.9 + 7;
        fill(C.warnSoft);
        doc.roundedRect(M, y, CW, cautionH, 2.2, 2.2, 'F');
        let cautionY = y + 4.8;
        cautionLines.forEach(function (line) {
          setFont(8.2, 'normal', C.ink2);
          doc.text(pdfSafe(line), M + 4, cautionY);
          cautionY += 3.9;
        });
        y += cautionH + 5;
      }

      const checkCols = [
        { key: 'label', label: 'ACCEPTANCE TARGET', w: 38 },
        { key: 'target', label: 'TARGET', w: 54 },
        { key: 'actual', label: 'MEASURED', w: 58 },
        { key: 'result', label: 'RESULT', w: 28 }
      ];
      function drawCheckHeader(top) {
        fill(C.dark);
        doc.rect(M, top, CW, 7.5, 'F');
        let x = M;
        checkCols.forEach(function (col) {
          text(col.label, x + 2.2, top + 5, { size: 6.4, style: 'bold', color: C.cream });
          x += col.w;
        });
        return top + 7.5;
      }
      y = drawCheckHeader(y);
      res.checks.forEach(function (check, index) {
        const resultLabel = check.missing ? 'NOT SET' : (check.pass === null ? (check.key === 'runs' ? 'NOT READY' : 'NO DATA') : (check.pass ? 'PASS' : 'FAIL'));
        const resultColor = check.missing ? C.warn : (check.pass === null ? C.muted : (check.pass ? C.ok : C.bad));
        const cells = {
          label: wrap(check.label, checkCols[0].w - 4.4, 8.2, 'bold'),
          target: wrap(check.targetText, checkCols[1].w - 4.4, 7.8, 'normal'),
          actual: wrap(check.actualText, checkCols[2].w - 4.4, 7.8, 'normal'),
          result: [resultLabel]
        };
        const lines = Math.max(cells.label.length, cells.target.length, cells.actual.length, 1);
        const rowH = lines * 3.8 + 4.2;
        if (y + rowH > BOTTOM) y = drawCheckHeader(newContentPage());
        if (index % 2 === 1) {
          fill(C.soft);
          doc.rect(M, y, CW, rowH, 'F');
        }
        let x = M;
        checkCols.forEach(function (col) {
          const arr = cells[col.key];
          arr.forEach(function (line, li) {
            let style = 'normal';
            let color = C.ink2;
            let size = 7.8;
            if (col.key === 'label') { style = 'bold'; color = C.ink; size = 8.2; }
            if (col.key === 'result') { style = 'bold'; color = resultColor; size = 7.4; }
            setFont(size, style, color);
            doc.text(line, x + 2.2, y + 4.8 + li * 3.8);
          });
          x += col.w;
        });
        rule(M, y + rowH, RIGHT, C.lineSoft, 0.22);
        y += rowH;
      });
      y += 12;

      if (y + 20 > BOTTOM) y = newContentPage();
      text('Recorded test runs', M, y, { size: 12, style: 'bold', color: C.ink });
      y += 5.5;
      if (!project.runs || !project.runs.length) {
        fill(C.soft);
        doc.roundedRect(M, y, CW, 18, 2.5, 2.5, 'F');
        text('No test runs were recorded for this project.', M + 4.5, y + 8.4, { size: 8.8, color: C.muted });
        text('Run the mission tests from the Run tests tab to measure the acceptance targets.', M + 4.5, y + 13.6, { size: 7.8, color: C.muted });
        return;
      }
      const runCols = [
        { key: 'mission', label: 'MISSION', w: 50 },
        { key: 'target', label: 'TARGET S', w: 17 },
        { key: 'actual', label: 'ACTUAL S', w: 17 },
        { key: 'result', label: 'RESULT', w: 16 },
        { key: 'interventions', label: 'INTERVENTIONS', w: 23 },
        { key: 'savedAt', label: 'SAVED', w: 22 },
        { key: 'note', label: 'NOTE', w: 33 }
      ];
      function drawRunHeader(top) {
        fill(C.dark);
        doc.rect(M, top, CW, 7.5, 'F');
        let x = M;
        runCols.forEach(function (col) {
          text(col.label, x + 2, top + 5, { size: 6.2, style: 'bold', color: C.cream });
          x += col.w;
        });
        return top + 7.5;
      }
      y += 6;
      y = drawRunHeader(y);
      project.runs.forEach(function (run, index) {
        const cells = {
          mission: wrap(run.mission, runCols[0].w - 4, 7.8, 'bold'),
          target: [run.targetSeconds === null || run.targetSeconds === undefined ? '-' : n(run.targetSeconds, 1)],
          actual: [n(run.actualSeconds, 1)],
          result: [run.result === 'pass' ? 'PASS' : 'FAIL'],
          interventions: [String(run.interventions)],
          savedAt: wrap(run.savedAt ? RO.fmtDateTime(run.savedAt) : '-', runCols[5].w - 4, 6.8, 'normal'),
          note: wrap(run.note || '-', runCols[6].w - 4, 6.9, 'normal')
        };
        const lines = Math.max(cells.mission.length, cells.savedAt.length, cells.note.length, 1);
        const rowH = lines * 3.7 + 4.2;
        if (y + rowH > BOTTOM) y = drawRunHeader(newContentPage());
        if (index % 2 === 1) {
          fill(C.soft);
          doc.rect(M, y, CW, rowH, 'F');
        }
        let x = M;
        runCols.forEach(function (col) {
          const arr = cells[col.key];
          arr.forEach(function (line, li) {
            let style = 'normal';
            let color = C.ink2;
            let size = 7.4;
            if (col.key === 'mission') { style = 'bold'; color = C.ink; size = 7.8; }
            if (col.key === 'result') { style = 'bold'; color = run.result === 'pass' ? C.ok : C.bad; size = 7.2; }
            if (col.key === 'savedAt' || col.key === 'note') { color = C.muted; size = 6.8; }
            setFont(size, style, color);
            doc.text(line, x + 2, y + 4.7 + li * 3.7);
          });
          x += col.w;
        });
        rule(M, y + rowH, RIGHT, C.lineSoft, 0.22);
        y += rowH;
      });
    }

    /* ---------------- Diagnostics and approved fixes ---------------- */

    function drawDiagnostics() {
      const snapshots = Array.isArray(project.snapshots) ? project.snapshots : [];
      let y = startSection(
        'SECTION 03  /  DIAGNOSTICS',
        'Diagnostics and approved fixes',
        snapshots.length + ' diagnostic ' + (snapshots.length === 1 ? 'snapshot' : 'snapshots') + ' recorded. Recommendation only: the app sends no command to a robot and never changes a robot setting by itself.'
      );

      if (!snapshots.length) {
        fill(C.soft);
        doc.roundedRect(M, y, CW, 24, 2.5, 2.5, 'F');
        text('No diagnostic snapshots were recorded for this project.', M + 5, y + 10, { size: 10.5, style: 'bold', color: C.ink });
        text('Snapshots come from the Diagnostics tab, a simulator stall, or an imported snapshot JSON file.', M + 5, y + 16.5, { size: 8.6, color: C.muted });
        return;
      }

      function actionLabel(action) {
        if (action === 'simulated_apply') return 'SIMULATED APPLY';
        if (action === 'approval') return 'APPROVAL';
        if (action === 'rejection') return 'REJECTION';
        if (action === 'snapshot') return 'SNAPSHOT';
        return String(action || '').toUpperCase();
      }

      function drawSnapFlow() {
        function ensureSpace(need) {
          if (y + need > BOTTOM) y = newContentPage() + 2;
        }
        function row(value, size, style, color, gap) {
          const lines = wrap(value, CW - 9, size || 8.2, style || 'normal');
          const lineH = (size || 8.2) * 0.48;
          ensureSpace(lines.length * lineH + (gap === undefined ? 2.2 : gap) + 2);
          lines.forEach(function (line) {
            setFont(size || 8.2, style || 'normal', color || C.ink2);
            doc.text(line, M + 5.5, y + (size || 8.2) * 0.34);
            y += lineH;
          });
          y += gap === undefined ? 2.2 : gap;
        }
        snapshots.slice().reverse().forEach(function (snap) {
          const p = snap.proposal || {};
          ensureSpace(26);
          const cardTop = y;
          // Measure the card, then draw a soft background behind its rows.
          const startY = y;
          y += 3.4;
          row(RO.Store.snapshotRef(snap) + '   /   ' + RO.fmtDateTime(snap.timestamp) + '   /   ' + snap.mission + '   /   ' + snap.mapZone, 9.2, 'bold', C.ink, 0.4);
          row('Robot ' + (snap.robotModel || '-') + '  /  Serial ' + (snap.serial || '-') + '  /  Source ' + snap.source + (snap.project ? '  /  Project ' + snap.project : '') + (snap.linkedRunId ? '  /  Linked run ' + snap.linkedRunId : ''), 7.6, 'normal', C.muted, 1.4);
          row('Cause: error codes ' + (snap.errorCodes || 'none') + '  /  zone ' + (snap.mapZone || '-') + '  /  Wi-Fi threshold ' + (snap.wifiHandoffThresholdDbm === null || snap.wifiHandoffThresholdDbm === undefined ? '-' : snap.wifiHandoffThresholdDbm + ' dBm') + '  /  handoffs ' + (snap.handoffCount10Min === null || snap.handoffCount10Min === undefined ? '-' : snap.handoffCount10Min) + '  /  speed ' + (snap.speedSetting === null || snap.speedSetting === undefined ? '-' : snap.speedSetting + ' m/s') + '  /  buffer ' + (snap.obstacleBufferCm === null || snap.obstacleBufferCm === undefined ? '-' : snap.obstacleBufferCm + ' cm') + '  /  battery ' + (snap.batteryPct === null || snap.batteryPct === undefined ? '-' : snap.batteryPct + '%') + '  /  charger ' + (snap.chargerState || 'unknown'), 7.8, 'normal', C.ink2, 0.8);
          row('Rule ' + (p.ruleId || '-') + (p.description ? ': ' + p.description : ''), 7.8, 'normal', C.ink2, 1.6);
          if (p.refused) {
            row('Rule proposed ' + (p.originalFixLabel || p.originalFix || 'a fix') + ' ' + (p.originalValueText || '') + '. REFUSED: the value is outside the allowed range. Escalated to vendor without clamping.', 8.2, 'bold', C.bad, 1.2);
            row('Proposed fix: Escalate to vendor   /   Confidence: low', 8.4, 'bold', C.ink, 1.0);
            row('Reason: ' + (p.reason || ''), 7.9, 'normal', C.ink2, 1.4);
          } else {
            row('Proposed fix: ' + (p.fixLabel || p.fix || '-') + (p.valueText ? ' to ' + p.valueText : '') + '   /   Confidence: ' + (p.confidence || 'low') + (p.escalated ? '   /   ESCALATED TO VENDOR' : ''), 8.4, 'bold', p.escalated ? C.warn : C.ink, 1.0);
            if (p.currentText || p.valueText) {
              row('Current value: ' + (p.currentText || '-') + '   /   Proposed value: ' + (p.valueText || '-'), 7.9, 'normal', C.ink2, 1.0);
            }
            row('Reason: ' + (p.reason || ''), 7.9, 'normal', C.ink2, 1.4);
          }
          const decision = snap.decision || { status: 'pending' };
          let statusLine;
          let statusColor = C.muted;
          if (decision.status === 'approved' && snap.applied) {
            statusLine = 'Approved by ' + (decision.by || '-') + ' on ' + RO.fmtDateTime(decision.at) + '. SIMULATED APPLY by ' + (snap.applied.by || '-') + ' on ' + RO.fmtDateTime(snap.applied.at) + ' (simulator only, no robot command sent).';
            statusColor = C.ok;
          } else if (decision.status === 'approved') {
            statusLine = 'Approved by ' + (decision.by || '-') + ' on ' + RO.fmtDateTime(decision.at) + '. Not yet applied in the simulator.';
            statusColor = C.ok;
          } else if (decision.status === 'rejected') {
            statusLine = 'Rejected by ' + (decision.by || '-') + ' on ' + RO.fmtDateTime(decision.at) + '. No change was made.';
            statusColor = C.bad;
          } else if (p.escalated) {
            statusLine = 'Escalated to vendor. No simulator apply is offered for this snapshot.';
            statusColor = C.warn;
          } else {
            statusLine = 'Pending approval. No fix is applied until a person approves it and presses SIMULATED APPLY inside the simulator.';
          }
          row('Status: ' + statusLine, 7.9, 'bold', statusColor, 1.0);
          if (snap.engineerNote) row('Engineer note: ' + snap.engineerNote, 7.6, 'normal', C.muted, 1.0);
          y += 2.8;
          // Card background drawn behind the rows would cover text, so use a left marker and a soft rule only.
          fill(p.escalated ? C.warn : C.accent);
          doc.rect(M, cardTop, 1.4, Math.max(6, y - cardTop - 3.2), 'F');
          rule(M, y - 1, RIGHT, C.lineSoft, 0.22);
          y += 3.2;
        });
      }
      drawSnapFlow();
    }

    /* ---------------- Audit trail ---------------- */

    function drawAudit() {
      const entries = Array.isArray(project.audit) ? project.audit : [];
      const chain = RO.Store.verifyAudit(project);
      let y = startSection(
        'SECTION 04  /  AUDIT TRAIL',
        'Audit trail',
        'A hash-chained entry is added for every snapshot, approval, rejection and simulated apply.'
      );

      fill(chain.ok ? C.okSoft : C.badSoft);
      doc.roundedRect(M, y, CW, 17, 2.5, 2.5, 'F');
      fill(chain.ok ? C.ok : C.bad);
      doc.roundedRect(M + 4, y + 3.6, chain.ok ? 32 : 38, 9.8, 1.8, 1.8, 'F');
      text(chain.ok ? 'CHAIN VALID' : 'CHAIN BROKEN', M + 4 + (chain.ok ? 16 : 19), y + 10.2, { size: 7.4, style: 'bold', color: C.white, align: 'center' });
      text(fitText(chain.ok ? chain.message + ' Each entry hash covers the entry fields and the hash of the entry before it.' : chain.message, CW - 52, 8, 'normal'), M + (chain.ok ? 41 : 47), y + 10, { size: 8, style: chain.ok ? 'normal' : 'bold', color: chain.ok ? C.ink2 : C.bad });
      y += 24;

      if (!entries.length) {
        fill(C.soft);
        doc.roundedRect(M, y, CW, 20, 2.5, 2.5, 'F');
        text('No audit entries were recorded for this project.', M + 5, y + 9, { size: 10, style: 'bold', color: C.ink });
        text('Record a diagnostic snapshot or approve and apply a fix in the simulator to start the audit trail.', M + 5, y + 14.8, { size: 8.2, color: C.muted });
        return;
      }

      function drawAuditHeader(top) {
        fill(C.dark);
        doc.rect(M, top, CW, 7.5, 'F');
        text('ENTRY', M + 2.2, top + 5, { size: 6.4, style: 'bold', color: C.cream });
        text('TIME', M + 14, top + 5, { size: 6.4, style: 'bold', color: C.cream });
        text('ACTOR', M + 52, top + 5, { size: 6.4, style: 'bold', color: C.cream });
        text('ACTION', M + 86, top + 5, { size: 6.4, style: 'bold', color: C.cream });
        text('DETAIL AND HASH CHAIN', M + 122, top + 5, { size: 6.4, style: 'bold', color: C.cream });
        return top + 7.5;
      }

      function actionLabel(action) {
        if (action === 'simulated_apply') return 'SIMULATED APPLY';
        return String(action || '').toUpperCase();
      }

      y = drawAuditHeader(y);
      entries.forEach(function (entry, index) {
        const detailLines = wrap(entry.detail || '-', CW - 125, 7.5, 'normal');
          const hashText = entry.hash || '(missing)';
        const rowH = 6.4 + detailLines.length * 3.5 + 7.6;
        if (y + rowH > BOTTOM) y = drawAuditHeader(newContentPage());
        if (index % 2 === 1) {
          fill(C.soft);
          doc.rect(M, y, CW, rowH, 'F');
        }
        text('#' + entry.seq, M + 2.2, y + 4.8, { size: 7.6, style: 'bold', color: C.ink });
        text(RO.fmtDateTime(entry.at), M + 14, y + 4.8, { size: 6.9, style: 'normal', color: C.ink2 });
        const actorLines = wrap(entry.actor || '-', 30, 7, 'bold');
        actorLines.slice(0, 2).forEach(function (line, li) { text(line, M + 52, y + 4.8 + li * 3.3, { size: 7, style: 'bold', color: C.ink }); });
        text(fitText(actionLabel(entry.action), 33, 6.8, 'bold'), M + 86, y + 4.8, { size: 6.8, style: 'bold', color: entry.action === 'simulated_apply' ? C.accentDark : C.ink2 });
        detailLines.forEach(function (line, li) {
          setFont(7.5, 'normal', C.ink2);
          doc.text(line, M + 122, y + 4.8 + li * 3.5);
        });
        const hy = y + 6.4 + detailLines.length * 3.5 + 0.8;
        doc.setFont('courier', 'normal');
        doc.setFontSize(5.2);
        doc.setTextColor(C.muted[0], C.muted[1], C.muted[2]);
        doc.text(pdfSafe('Hash ' + hashText), M + 14, hy);
        doc.text(pdfSafe('Prev ' + (entry.prevHash || '(missing)')), M + 14, hy + 2.9);
        rule(M, y + rowH, RIGHT, C.lineSoft, 0.22);
        y += rowH;
      });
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
        'SECTION 05  /  ISSUES LOG',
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
        if (source) meta += '   /   Source: ' + source.code + (source.standards && source.standards.length ? ' (' + source.standards.join(', ') + ')' : '');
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
        'SECTION 06  /  SETTINGS RECORD',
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
        'SECTION 07  /  ACCEPTANCE',
        'Customer sign-off',
        'Customer acceptance of the completed checks, measured result and any open issues listed below.'
      );

      if (!signoff) {
        fill(C.warnSoft);
        doc.roundedRect(M, y, CW, 22, 2.5, 2.5, 'F');
        text('This project is not signed.', M + 5, y + 9, { size: 11, style: 'bold', color: C.warn });
        text('A current customer signature is needed before a handover report can be issued.', M + 5, y + 15.5, { size: 8.6, color: C.ink2 });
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

      const signedOutcome = signoff.resultAtSignoff || RO.Store.computeResults(project).overall;
      if (signedOutcome !== 'pass') {
        const isFail = signedOutcome === 'fail';
        fill(isFail ? C.badSoft : C.warnSoft);
        doc.roundedRect(M, y, CW, 15, 2.5, 2.5, 'F');
        text('MEASURED RESULT AT SIGN-OFF: ' + (isFail ? 'FAIL' : 'NOT READY'), M + 4.5, y + 6.3, { size: 8.2, style: 'bold', color: isFail ? C.bad : C.warn });
        const ackLine = signoff.resultAtSignoff
          ? (signoff.resultAcknowledged ? 'The signer confirmed this measured result before signing.' : 'The signer recorded this result.')
          : 'This older sign-off has no recorded measured-result acknowledgement.';
        text(fitText(ackLine, CW - 9, 7.8, 'normal'), M + 4.5, y + 11.4, { size: 7.8, color: C.ink2 });
        y += 21;
      }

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
      const sigH = 56;
      fill(C.surface);
      doc.roundedRect(sigX, sigTop, sigW, sigH, 2.5, 2.5, 'F');
      stroke(C.line);
      doc.setLineWidth(0.25);
      doc.roundedRect(sigX, sigTop, sigW, sigH, 2.5, 2.5, 'S');
      text('CUSTOMER SIGNATURE', sigX + 4, sigTop + 6.2, { size: 6.6, style: 'bold', color: C.muted });
      try {
        doc.addImage(signoff.signature, 'PNG', sigX + 5.5, sigTop + 8.5, 76, 26);
      } catch (error) { /* leave the box empty if the signature image cannot be drawn */ }
      rule(sigX + 4, sigTop + 37, RIGHT - 4, C.line, 0.3);
      text(fitText(signoff.typedName + '  /  ' + signoff.customerName, sigW - 8, 7.9, 'normal'), sigX + 4, sigTop + 43.5, { size: 7.9, color: C.ink2 });
      text('Authorised signatory', sigX + 4, sigTop + 49, { size: 7.2, color: C.muted });

      y = Math.max(factY + 1, sigTop + sigH + 8);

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
      ensureSpace(68, 'Customer sign-off  (continued)');
      fill(C.neutralSoft);
      doc.roundedRect(M, y, CW, 60, 2.2, 2.2, 'F');
      text('RECORD ID', M + 4, y + 6.3, { size: 6.4, style: 'bold', color: C.muted });
      doc.setFont('courier', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(C.ink[0], C.ink[1], C.ink[2]);
      doc.text(pdfSafe(signoff.recordId || 'Not assigned'), M + 4, y + 11.8);
      text('VERIFICATION CODE (FIRST 16 CHARACTERS OF THE RECORD HASH)', M + 4, y + 17.8, { size: 6.4, style: 'bold', color: C.muted });
      doc.setFont('courier', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(C.ink[0], C.ink[1], C.ink[2]);
      doc.text(pdfSafe(RO.Store.verificationCode(signoff.sha256) || 'Not available'), M + 4, y + 23.2);
      text('RECORD FINGERPRINT', M + 4, y + 29, { size: 6.4, style: 'bold', color: C.muted });
      doc.setFont('courier', 'bold');
      doc.setFontSize(8.4);
      doc.setTextColor(C.ink[0], C.ink[1], C.ink[2]);
      doc.text(pdfSafe(signoff.fingerprint), M + 4, y + 34.2);
      text('SHA-256 RECORD HASH', M + 4, y + 40, { size: 6.4, style: 'bold', color: C.muted });
      doc.setFont('courier', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(C.ink[0], C.ink[1], C.ink[2]);
      doc.text(pdfSafe(signoff.sha256 || 'Not recorded. Sign again to create a hash.'), M + 4, y + 45.4);
      setFont(7.4, 'normal', C.muted);
      doc.text(pdfSafe('Signed copy for ' + project.customer + '. The SHA-256 hash covers the canonical JSON of the full record. Any later edit changes the hash and needs a new signature.'), M + 4, y + 50.2, { maxWidth: CW - 8 });
      doc.text(pdfSafe('Verification code: first 16 characters of the record hash. It checks consistency with the hash, not who created the record.'), M + 4, y + 56.6, { maxWidth: CW - 8 });
    }

    /* ---------------- Build and number pages ---------------- */

    drawCover();
    drawChecklist();
    drawResults();
    drawDiagnostics();
    drawAudit();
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
    const filename = 'Attest-Handover-' + RO.slugify(project.customer) + '-' + RO.slugify(project.serial) + '-' + RO.todayISO() + '.pdf';
    return { blob: blob, filename: filename, pages: doc.getNumberOfPages() };
  }

  RO.Pdf = {
    preload: function () { return loadJsPdf().catch(function () { return null; }); },
    build: build,
    exportFile: exportFile,
    pdfSafe: pdfSafe
  };
})();
