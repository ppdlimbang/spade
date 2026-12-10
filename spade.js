let backendApi = null;
try { backendApi = await import('./backend-client.js'); }
catch (err) { console.warn('Supabase backend tidak dapat dimuatkan.', err); }
(function() {
  var isGasMode = typeof google !== "undefined" && !!google.script?.run;
  var isSupabaseMode = !!backendApi && !isGasMode;
  var authUser = null;
  var isStaffUser = false;
  var SECTOR_ORDER = [
    "Sektor Pengurusan", "Sektor Perancangan", "Sektor Pembelajaran",
    "Sektor Pengurusan Sekolah", "Sektor Pembangunan Murid",
    "Sektor Psikologi dan Kaunseling", "Sektor Pentaksiran dan Peperiksaan",
    "PTIS", "Unit Infrastruktur", "Unit Kewangan", "Kelab Rekreasi"
  ];

  var QUARTERS = [
    { key: "Q1", vol: "EDISI 01", months: "JANUARI — MAC", monthNums: [1, 2, 3], primary: "#4338ca", dark: "#1e1b4b", soft: "#eef2ff" },
    { key: "Q2", vol: "EDISI 02", months: "APRIL — JUN", monthNums: [4, 5, 6], primary: "#0f766e", dark: "#134e4a", soft: "#f0fdfa" },
    { key: "Q3", vol: "EDISI 03", months: "JULAI — SEPTEMBER", monthNums: [7, 8, 9], primary: "#b45309", dark: "#451a03", soft: "#fffbeb" },
    { key: "Q4", vol: "EDISI 04", months: "OKTOBER — DISEMBER", monthNums: [10, 11, 12], primary: "#9f1239", dark: "#4c0519", soft: "#fff1f2" }
  ];

  var FALLBACK_IMG = "https://images.unsplash.com/photo-1523580494863-6f3031224c94?auto=format&fit=crop&w=1000&q=80";
  var allRecords = [];
  var allFeedback = [];
  var pendingImages = [];
  var pendingPdf = null;
  var imageProcessing = false;
  var carouselIdx = 0;
  var carouselTimer = null;
  var activeMagContext = null;

  function extractDriveId(url) {
    if (!url) return "";
    var m = url.match(/[?&]id=([a-zA-Z0-9_-]{20,})/) || url.match(/\/d\/([a-zA-Z0-9_-]{20,})/);
    return m ? m[1] : "";
  }

  function parseImages(picStr) {
    if (!picStr) return [];
    return String(picStr).split(/\n|,(?=\s*https?:\/\/)/).map(function(s) { return s.trim(); }).filter(Boolean).map(function(url) {
      var id = extractDriveId(url);
      return id ? ("https://lh3.googleusercontent.com/d/" + id + "=w1200") : url;
    });
  }

  function esc(str) {
    return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function showStatus(msg, type) {
    var el = document.getElementById("statusBanner");
    if (!el) return;
    if (!msg) { el.className = "status-banner"; el.textContent = ""; return; }
    el.className = "status-banner " + (type || "info");
    el.textContent = msg;
  }

  window.switchTab = function(tabId) {
    var files = { feed: "index.html", pengisian: "pengisian.html", tetapan: "tetapan.html", analitik: "analitik.html", muatturun: "muat-turun.html", kenali: "kenali.html" };
    window.location.href = files[tabId] || "index.html";
  };

  function populateSelects() {
    var extras = [];
    allRecords.forEach(function(r) {
      if (r.sektor && SECTOR_ORDER.indexOf(r.sektor) === -1 && extras.indexOf(r.sektor) === -1) extras.push(r.sektor);
    });
    var fullSecs = SECTOR_ORDER.concat(extras);
    ["feedSector", "adminSector", "expSector", "fSektor", "eSektor"].forEach(function(id) {
      var el = document.getElementById(id);
      if (!el) return;
      var keepAll = (id === "feedSector" || id === "adminSector" || id === "expSector");
      el.innerHTML = keepAll ? '<option value="ALL">Semua Sektor / Unit</option>' : "";
      fullSecs.forEach(function(sec) {
        var opt = document.createElement("option");
        opt.value = sec; opt.textContent = sec;
        el.appendChild(opt);
      });
    });

    var years = [];
    allRecords.forEach(function(r) {
      var y = (r.mula || "").slice(0, 4);
      if (/^\d{4}$/.test(y) && years.indexOf(y) === -1) years.push(y);
    });
    years.sort().reverse();
    if (!years.length) years.push(String(new Date().getFullYear()));

    ["feedYear", "expYear"].forEach(function(id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.innerHTML = '<option value="ALL">Semua Tahun</option>' + years.map(function(y) { return '<option value="' + y + '">' + y + '</option>'; }).join("");
    });
    var by = document.getElementById("bookYearSelect");
    if (by) by.innerHTML = years.map(function(y) { return '<option value="' + y + '">Tahun ' + y + '</option>'; }).join("");
    window.renderOPRRecordOptions();
  }

  window.renderOPRRecordOptions = function() {
    var recordSelect = document.getElementById("expRecord");
    if (!recordSelect) return;
    var sectorSelect = document.getElementById("expSector");
    var yearSelect = document.getElementById("expYear");
    var sec = sectorSelect ? sectorSelect.value : "ALL";
    var yr = yearSelect ? yearSelect.value : "ALL";
    var current = recordSelect.value;
    var filteredRecords = allRecords.filter(function(r) {
      return (sec === "ALL" || r.sektor === sec) && (yr === "ALL" || String(r.mula || "").indexOf(yr) === 0);
    }).sort(function(a, b) {
      return String(b.mula || "").localeCompare(String(a.mula || ""));
    });
    recordSelect.innerHTML = '<option value="">Pilih satu rekod aktiviti (' + filteredRecords.length + ')</option>' + filteredRecords.map(function(r) {
      var date = r.mula ? r.mula + " · " : "";
      return '<option value="' + esc(r.id) + '">' + esc(date + (r.tajuk || "Aktiviti tanpa tajuk")) + '</option>';
    }).join("");
    if (filteredRecords.some(function(r) { return String(r.id) === String(current); })) recordSelect.value = current;
  };

  window.loadAllData = function(showLoading) {
    if (showLoading) showStatus(isSupabaseMode ? "Memuatkan rekod daripada Supabase..." : "Memuatkan data terkini daripada Google Sheets...", "info");
    if (isSupabaseMode) {
      Promise.all([backendApi.getSpadeActivities(), backendApi.getSpadeFeedback()])
        .then(function(results) {
          allRecords = results[0];
          allFeedback = results[1];
          showStatus(allRecords.length ? "" : "Sambungan Supabase berjaya. Belum ada rekod aktiviti.", allRecords.length ? "" : "info");
          populateSelects();
          renderCarousel();
          window.renderFeedGrid();
          window.renderAdminTable();
          window.renderAnalytics();
          window.renderBookshelf();
          window.renderFeedbackList();
        })
        .catch(function(err) {
          showStatus("Supabase belum dapat membaca data. Semak Data API, RLS dan sambungan Internet: " + (err && err.message ? err.message : err), "error");
        });
    } else if (isGasMode) {
      google.script.run
        .withSuccessHandler(function(records) {
          allRecords = Array.isArray(records) ? records : [];
          showStatus(allRecords.length ? "" : "Sambungan berjaya, tetapi tiada rekod ditemui.", allRecords.length ? "" : "info");
          populateSelects();
          renderCarousel();
          window.renderFeedGrid();
          window.renderAdminTable();
          window.renderAnalytics();
          window.renderBookshelf();
        })
        .withFailureHandler(function(err) {
          showStatus("Gagal membaca Google Sheets: " + (err && err.message ? err.message : err), "error");
        })
        .getRecords();

      google.script.run
        .withSuccessHandler(function(fbs) {
          allFeedback = Array.isArray(fbs) ? fbs : [];
          window.renderFeedbackList();
        })
        .getFeedback();
    } else {
      showStatus("Supabase backend tidak dapat dimuatkan. Semak sambungan Internet atau buka laman melalui HTTP/HTTPS.", "error");
      populateSelects();
    }
  };

  function renderCarousel() {
    var box = document.getElementById("heroCarousel");
    if (!box) return;
    if (!allRecords.length) {
      box.innerHTML = '<div style="height:100%;display:flex;align-items:center;justify-content:center;color:#cbd5e1;">Tiada rekod eBuletin buat masa ini.</div>';
      return;
    }
    var slides = allRecords.slice(0, 6);
    carouselIdx = 0;
    box.innerHTML = slides.map(function(rec, i) {
      var cover = parseImages(rec.pic)[0] || FALLBACK_IMG;
      return '<div class="carousel-slide ' + (i === 0 ? "active" : "") + '" onclick="window.openDetail(\'' + esc(rec.id) + '\')">' +
        '<img src="' + esc(cover) + '" onerror="this.src=\'' + FALLBACK_IMG + '\'">' +
        '<div class="carousel-grad"></div>' +
        '<div class="carousel-content">' +
          '<span class="carousel-badge">' + esc(rec.sektor) + '</span>' +
          '<div class="carousel-title">' + esc(rec.tajuk) + '</div>' +
          '<div class="carousel-desc">' + esc(rec.penerangan) + '</div>' +
          '<div class="carousel-meta"><span>📅 ' + esc(rec.mula || "-") + ' • 📍 ' + esc(rec.tempat || "-") + '</span><span>❤️ ' + (rec.likes || 0) + ' Suka</span></div>' +
        '</div></div>';
    }).join("") +
    '<button type="button" class="carousel-nav-btn carousel-prev" onclick="event.stopPropagation(); window.moveCarousel(-1)">‹</button>' +
    '<button type="button" class="carousel-nav-btn carousel-next" onclick="event.stopPropagation(); window.moveCarousel(1)">›</button>' +
    '<div class="carousel-dots">' + slides.map(function(_, i) {
      return '<button type="button" class="carousel-dot ' + (i === 0 ? "active" : "") + '" onclick="event.stopPropagation(); window.setCarousel(' + i + ')"></button>';
    }).join("") + '</div>';

    clearInterval(carouselTimer);
    carouselTimer = setInterval(function() { window.moveCarousel(1); }, 5000);
  }

  window.setCarousel = function(idx) {
    var slides = document.querySelectorAll(".carousel-slide");
    var dots = document.querySelectorAll(".carousel-dot");
    if (!slides.length) return;
    carouselIdx = (idx + slides.length) % slides.length;
    for (var i = 0; i < slides.length; i++) {
      slides[i].classList.toggle("active", i === carouselIdx);
      if (dots[i]) dots[i].classList.toggle("active", i === carouselIdx);
    }
  };
  window.moveCarousel = function(step) { window.setCarousel(carouselIdx + step); };

  window.renderFeedGrid = function() {
    var grid = document.getElementById("feedGrid");
    if (!grid) return;
    var q = (document.getElementById("feedSearch").value || "").toLowerCase();
    var sec = document.getElementById("feedSector").value;
    var yr = document.getElementById("feedYear").value;
    var filtered = allRecords.filter(function(r) {
      var mQ = !q || (r.tajuk + " " + r.penerangan + " " + r.tempat + " " + r.sektor).toLowerCase().indexOf(q) > -1;
      var mS = sec === "ALL" || r.sektor === sec;
      var mY = yr === "ALL" || (r.mula || "").indexOf(yr) === 0;
      return mQ && mS && mY;
    });
    document.getElementById("feedCountLabel").textContent = "Memaparkan " + filtered.length + " daripada " + allRecords.length + " rekod eBuletin";
    if (!filtered.length) {
      grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:32px;color:#64748b;">Tiada rekod sepadan ditemui.</div>';
      return;
    }
    grid.innerHTML = filtered.map(function(rec) {
      var thumb = parseImages(rec.pic)[0] || FALLBACK_IMG;
      return '<article class="feed-card" onclick="window.openDetail(\'' + esc(rec.id) + '\')">' +
        '<div class="feed-thumb"><img src="' + esc(thumb) + '" loading="lazy" onerror="this.src=\'' + FALLBACK_IMG + '\'"></div>' +
        '<div class="feed-body">' +
          '<div class="feed-top-row"><span class="sector-pill">' + esc(rec.sektor) + '</span><span class="date-lbl">' + esc(rec.mula || "-") + '</span></div>' +
          '<h3 class="feed-title">' + esc(rec.tajuk) + '</h3>' +
          '<p class="feed-desc">' + esc(rec.penerangan || "Tiada penerangan.") + '</p>' +
          '<div class="feed-footer"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:68%;">📍 ' + esc(rec.tempat || "-") + '</span>' +
          '<button type="button" class="like-pill" onclick="event.stopPropagation(); window.handleLike(\'' + esc(rec.id) + '\', this)">❤️ ' + (rec.likes || 0) + '</button></div>' +
        '</div></article>';
    }).join("");
  };

  window.openDetail = function(id) {
    var rec = allRecords.find(function(r) { return r.id === id; });
    if (!rec) return;
    var imgs = parseImages(rec.pic);
    document.getElementById("detailModalBody").innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px;">' +
        '<div><span class="sector-pill">' + esc(rec.sektor) + '</span><h3 style="font-size:20px;font-weight:800;margin-top:8px;">' + esc(rec.tajuk) + '</h3>' +
        '<div style="font-size:12.5px;color:#64748b;margin-top:4px;">📅 ' + esc(rec.mula) + ' • 📍 ' + esc(rec.tempat) + '</div></div>' +
        '<button type="button" class="btn btn-outline" onclick="window.closeModal(\'detailModal\')">✕</button>' +
      '</div>' +
      (imgs.length ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:14px 0;">' +
        imgs.map(function(u) { return '<img src="' + esc(u) + '" style="width:100%;height:210px;object-fit:cover;border-radius:12px;" onerror="this.src=\'' + FALLBACK_IMG + '\'">'; }).join("") + '</div>' : "") +
      '<div style="display:grid;gap:12px;margin-top:12px;">' +
        [['Sasaran', rec.sasaran], ['Objektif', rec.penerangan], ['Dapatan', rec.dapatan], ['Tindak Susul', rec.tindansusul]].filter(function(item) { return item[1]; }).map(function(item) { return '<section><strong>' + esc(item[0]) + '</strong><p style="font-size:14px;line-height:1.75;color:#334155;white-space:pre-line;margin:4px 0 0;">' + esc(item[1]) + '</p></section>'; }).join('') +
      '</div>' +
      ((rec.documents || []).length ? '<div style="margin-top:16px;border-top:1px solid #e2e8f0;padding-top:14px;"><strong>Lampiran dokumen</strong>' + rec.documents.map(function(file) {
        return '<p style="margin-top:8px;"><a href="' + esc(file.url) + '" target="_blank" rel="noopener noreferrer">📄 ' + esc(file.name || 'Buka PDF') + '</a></p>';
      }).join('') + '</div>' : '');
    document.getElementById("detailModal").classList.add("open");
  };

  window.closeModal = function(id) { document.getElementById(id).classList.remove("open"); };

  window.handleLike = function(id, btn) {
    var rec = allRecords.find(function(r) { return r.id === id; });
    if (rec) { rec.likes = (rec.likes || 0) + 1; if (btn) btn.textContent = "❤️ " + rec.likes; }
    if (isGasMode) google.script.run.toggleLikeRecord(id);
  };

  var MAX_IMAGE_DATA_URL_LENGTH = 165000;
  function compressImageFile(file) {
    return new Promise(function(resolve, reject) {
      if (!file.type || file.type.indexOf("image/") !== 0) { reject(new Error("Pilih fail gambar sahaja.")); return; }
      if (file.size > 20 * 1024 * 1024) { reject(new Error("Saiz gambar asal mestilah 20 MB atau kurang.")); return; }
      var reader = new FileReader();
      reader.onerror = function() { reject(new Error("Gambar tidak dapat dibaca.")); };
      reader.onload = function(event) {
        var img = new Image();
        img.onerror = function() { reject(new Error("Format gambar ini tidak disokong oleh pelayar.")); };
        img.onload = function() {
          var canvas = document.createElement("canvas");
          var maxDimension = 1200;
          var quality = 0.72;
          for (var attempt = 0; attempt < 8; attempt++) {
            var scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
            var data = canvas.toDataURL("image/jpeg", quality);
            if (data.length <= MAX_IMAGE_DATA_URL_LENGTH) {
              resolve({ name: file.name, data: data });
              return;
            }
            if (quality > 0.5) quality -= 0.08;
            else { maxDimension = Math.max(480, Math.round(maxDimension * 0.8)); quality = 0.72; }
          }
          reject(new Error("Gambar terlalu besar selepas dikecilkan. Cuba pilih gambar lain."));
        };
        img.src = event.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  window.handleImageFiles = function(files) {
    var input = document.getElementById("fImages");
    var selected = Array.prototype.slice.call(files || []);
    var slots = 4 - pendingImages.length;
    if (!selected.length) return;
    if (imageProcessing) { input.value = ""; return; }
    if (selected.length > slots) showStatus("Maksimum 4 gambar boleh dilampirkan pada satu rekod.", "error");
    selected = selected.slice(0, slots);
    if (!selected.length) { input.value = ""; return; }
    imageProcessing = true;
    input.disabled = true;
    Promise.all(selected.map(compressImageFile)).then(function(images) {
      pendingImages = pendingImages.concat(images);
      window.renderImagePreviews();
      showStatus("Gambar sedia disimpan bersama rekod.", "info");
    }).catch(function(err) {
      showStatus(err.message || "Gambar tidak dapat diproses.", "error");
    }).finally(function() {
      imageProcessing = false;
      input.disabled = false;
      input.value = "";
    });
  };

  window.renderImagePreviews = function() {
    document.getElementById("imagePreviewStrip").innerHTML = pendingImages.map(function(img, i) {
      return '<div class="preview-item"><img src="' + img.data + '"><button type="button" class="preview-del" onclick="window.removePendingImg(' + i + ')">✕</button></div>';
    }).join("");
  };
  window.removePendingImg = function(i) { pendingImages.splice(i, 1); window.renderImagePreviews(); };

  window.handlePdfFile = function(files) {
    var input = document.getElementById('fPdf');
    var file = files && files[0];
    if (!file) return;
    if ((file.type && file.type !== 'application/pdf') || !/\.pdf$/i.test(file.name)) {
      showStatus('Pilih satu fail PDF sahaja.', 'error'); input.value = ''; return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showStatus('Saiz PDF maksimum 10 MB.', 'error'); input.value = ''; return;
    }
    pendingPdf = file;
    var label = document.getElementById('pdfFileLabel');
    if (label) label.textContent = file.name + ' (' + (file.size / 1024 / 1024).toFixed(2) + ' MB)';
  };
  window.removePendingPdf = function() {
    pendingPdf = null;
    var input = document.getElementById('fPdf');
    var label = document.getElementById('pdfFileLabel');
    if (input) input.value = '';
    if (label) label.textContent = 'Tiada PDF dipilih';
  };

  function dataUrlToBlob(dataUrl) {
    var parts = dataUrl.split(',');
    var mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/jpeg';
    var raw = atob(parts[1]);
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new File([bytes], 'gambar-' + Date.now() + '.jpg', { type: mime });
  }

  async function uploadPendingMedia(activityId, uploaded) {
    for (var i = 0; i < pendingImages.length; i++) {
      uploaded.push(await backendApi.uploadSpadeMedia(activityId, dataUrlToBlob(pendingImages[i].data), 'image', i + 1));
    }
    if (pendingPdf) uploaded.push(await backendApi.uploadSpadeMedia(activityId, pendingPdf, 'pdf', 1));
    return uploaded;
  }

  window.handleAddRecord = function(e) {
    e.preventDefault();
    if (imageProcessing) { showStatus("Tunggu sehingga gambar selesai dikecilkan.", "error"); return; }
    if (isSupabaseMode) {
      var backendBtn = document.getElementById("btnSubmitRecord");
      backendBtn.disabled = true; backendBtn.textContent = (pendingImages.length || pendingPdf) ? "Menyimpan rekod dan lampiran..." : "Menyimpan rekod...";
      var activityId = null;
      var uploadedAssets = [];
      backendApi.addSpadeActivity({
        tajuk: document.getElementById("fTajuk").value.trim(),
        sektor: document.getElementById("fSektor").value,
        tempat: document.getElementById("fTempat").value.trim(),
        mula: document.getElementById("fMula").value,
        tamat: document.getElementById("fTamat").value || document.getElementById("fMula").value,
        sasaran: document.getElementById("fSasaran").value.trim(),
        penerangan: document.getElementById("fPenerangan").value.trim(),
        dapatan: document.getElementById("fDapatan").value.trim(),
        tindansusul: document.getElementById("fTindansusul").value.trim()
      }).then(async function(id) {
        activityId = id;
        await uploadPendingMedia(id, uploadedAssets);
        await backendApi.updateSpadeActivityMedia(id, uploadedAssets);
      }).then(function() {
        backendBtn.disabled = false; backendBtn.textContent = "Hantar & Simpan Rekod";
        document.getElementById("addRecordForm").reset();
        pendingImages = []; window.renderImagePreviews();
        window.removePendingPdf();
        showStatus("Rekod dan lampiran berjaya disimpan ke Supabase.", "info");
        window.loadAllData(true);
        window.switchTab("feed", document.querySelectorAll(".nav-btn")[0]);
      }).catch(async function(err) {
        if (activityId) {
          try {
            await backendApi.deleteSpadeActivity(activityId);
          } catch (cleanupError) { console.error('Pembersihan rekod gagal:', cleanupError); }
        }
        showStatus("Rekod/lampiran gagal disimpan: " + (err && err.message ? err.message : err), "error");
      }).finally(function() { backendBtn.disabled = false; backendBtn.textContent = "Hantar & Simpan Rekod"; });
      return;
    }
    var btn = document.getElementById("btnSubmitRecord");
    btn.disabled = true; btn.textContent = "Menyimpan...";
    var payload = {
      tajuk: document.getElementById("fTajuk").value.trim(),
      sektor: document.getElementById("fSektor").value,
      tempat: document.getElementById("fTempat").value.trim(),
      mula: document.getElementById("fMula").value,
      tamat: document.getElementById("fTamat").value || document.getElementById("fMula").value,
      sasaran: document.getElementById("fSasaran").value.trim(),
      penerangan: document.getElementById("fPenerangan").value.trim(),
      dapatan: document.getElementById("fDapatan").value.trim(),
      tindansusul: document.getElementById("fTindansusul").value.trim(),
      images: pendingImages
    };
    google.script.run
      .withSuccessHandler(function() {
        btn.disabled = false; btn.textContent = "💾 Hantar & Simpan Rekod";
        document.getElementById("addRecordForm").reset();
        pendingImages = []; window.renderImagePreviews();
        window.loadAllData(true);
        window.switchTab("feed", document.querySelectorAll(".nav-btn")[0]);
      })
      .withFailureHandler(function(err) {
        btn.disabled = false; btn.textContent = "💾 Hantar & Simpan Rekod";
        showStatus("Ralat simpan: " + err.message, "error");
      })
      .addRecord(payload);
  };

  window.renderAdminTable = function() {
    var tbody = document.getElementById("adminTableBody");
    if (!tbody) return;
    var q = (document.getElementById("adminSearch").value || "").toLowerCase();
    var sec = document.getElementById("adminSector").value;
    var rows = allRecords.filter(function(r) {
      return (!q || (r.tajuk + " " + r.tempat + " " + r.sektor).toLowerCase().indexOf(q) > -1) && (sec === "ALL" || r.sektor === sec);
    });
    if (!rows.length) { tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#64748b;padding:24px;">Tiada rekod ditemui.</td></tr>'; return; }
    tbody.innerHTML = rows.map(function(r) {
      if (isSupabaseMode && !isStaffUser) return '<tr><td>' + esc(r.mula || "-") + '</td><td style="font-weight:700;">' + esc(r.tajuk) + '</td><td><span class="sector-pill">' + esc(r.sektor) + '</span></td><td>' + esc(r.tempat || "-") + '</td><td style="text-align:right;color:#64748b;font-size:12px;">Staf sahaja</td></tr>';
      return '<tr><td>' + esc(r.mula || "-") + '</td><td style="font-weight:700;">' + esc(r.tajuk) + '</td><td><span class="sector-pill">' + esc(r.sektor) + '</span></td><td>' + esc(r.tempat || "-") + '</td>' +
        '<td style="text-align:right;white-space:nowrap;"><button type="button" class="btn btn-outline" style="padding:6px 10px;font-size:12px;" onclick="window.openEdit(\'' + esc(r.id) + '\')">✏️ Edit</button> ' +
        '<button type="button" class="btn btn-danger" style="padding:6px 10px;font-size:12px;" onclick="window.confirmDelete(\'' + esc(r.id) + '\')">🗑️</button></td></tr>';
    }).join("");
  };

  window.openEdit = function(id) {
    if (isSupabaseMode && !isStaffUser) { showStatus("Log masuk staf diperlukan untuk mengedit rekod.", "error"); return; }
    var r = allRecords.find(function(x) { return x.id === id; });
    if (!r) return;
    document.getElementById("eId").value = r.id;
    document.getElementById("eTajuk").value = r.tajuk;
    document.getElementById("eSektor").value = r.sektor;
    document.getElementById("eTempat").value = r.tempat;
    document.getElementById("eMula").value = r.mula;
    document.getElementById("eTamat").value = r.tamat || r.mula;
    document.getElementById("eSasaran").value = r.sasaran || "";
    document.getElementById("ePenerangan").value = r.penerangan || "";
    document.getElementById("eDapatan").value = r.dapatan || "";
    document.getElementById("eTindansusul").value = r.tindansusul || "";
    document.getElementById("editModal").classList.add("open");
  };

  window.handleUpdateRecord = function(e) {
    e.preventDefault();
    if (isSupabaseMode) {
      if (!isStaffUser) { showStatus("Log masuk staf diperlukan untuk mengemas kini rekod.", "error"); return; }
      var backendEditBtn = document.getElementById("btnSaveEdit");
      backendEditBtn.disabled = true;
      backendApi.updateSpadeActivity(document.getElementById("eId").value, {
        tajuk: document.getElementById("eTajuk").value.trim(),
        sektor: document.getElementById("eSektor").value,
        tempat: document.getElementById("eTempat").value.trim(),
        mula: document.getElementById("eMula").value,
        tamat: document.getElementById("eTamat").value || document.getElementById("eMula").value,
        sasaran: document.getElementById("eSasaran").value.trim(),
        penerangan: document.getElementById("ePenerangan").value.trim(),
        dapatan: document.getElementById("eDapatan").value.trim(),
        tindansusul: document.getElementById("eTindansusul").value.trim()
      }).then(function() { window.closeModal("editModal"); showStatus("Rekod berjaya dikemas kini.", "info"); window.loadAllData(true); })
        .catch(function(err) { showStatus("Gagal kemas kini: " + (err && err.message ? err.message : err), "error"); })
        .finally(function() { backendEditBtn.disabled = false; });
      return;
    }
    var btn = document.getElementById("btnSaveEdit");
    btn.disabled = true;
    google.script.run
      .withSuccessHandler(function() { btn.disabled = false; window.closeModal("editModal"); window.loadAllData(true); })
      .withFailureHandler(function(err) { btn.disabled = false; alert("Gagal kemas kini: " + err.message); })
      .updateRecord({
        id: document.getElementById("eId").value,
        tajuk: document.getElementById("eTajuk").value.trim(),
        sektor: document.getElementById("eSektor").value,
        tempat: document.getElementById("eTempat").value.trim(),
        mula: document.getElementById("eMula").value,
        tamat: document.getElementById("eTamat").value,
        sasaran: document.getElementById("eSasaran").value.trim(),
        penerangan: document.getElementById("ePenerangan").value.trim(),
        dapatan: document.getElementById("eDapatan").value.trim(),
        tindansusul: document.getElementById("eTindansusul").value.trim()
      });
  };

  window.confirmDelete = function(id) {
    if (isSupabaseMode && !isStaffUser) { showStatus("Log masuk staf diperlukan untuk memadam rekod.", "error"); return; }
    if (!confirm("Anda pasti mahu memadam rekod ini?")) return;
    if (isSupabaseMode) {
      backendApi.deleteSpadeActivity(id).then(function() { showStatus("Rekod telah dipadam.", "info"); window.loadAllData(true); })
        .catch(function(err) { showStatus("Gagal memadam rekod: " + (err && err.message ? err.message : err), "error"); });
      return;
    }
    google.script.run.withSuccessHandler(function() { window.loadAllData(true); }).deleteRecord(id);
  };

  window.renderAnalytics = function() {
    if (!document.getElementById("kpiGrid")) return;
    var total = allRecords.length;
    var secSet = {};
    var totalLikes = 0, withPhotos = 0;
    allRecords.forEach(function(r) {
      if (r.sektor) secSet[r.sektor] = (secSet[r.sektor] || 0) + 1;
      totalLikes += (r.likes || 0);
      if (parseImages(r.pic).length > 0) withPhotos++;
    });
    var entries = Object.keys(secSet).map(function(k) { return [k, secSet[k]]; }).sort(function(a, b) { return b[1] - a[1]; });
    document.getElementById("kpiGrid").innerHTML =
      '<div class="kpi-card"><div class="kpi-val">' + total + '</div><div class="kpi-lbl">Jumlah Rekod</div></div>' +
      '<div class="kpi-card"><div class="kpi-val">' + entries.length + '</div><div class="kpi-lbl">Sektor Aktif</div></div>' +
      '<div class="kpi-card"><div class="kpi-val">' + withPhotos + '</div><div class="kpi-lbl">Rekod Bergambar</div></div>' +
      '<div class="kpi-card"><div class="kpi-val">' + totalLikes + '</div><div class="kpi-lbl">Jumlah Suka</div></div>';
    var maxVal = entries.length ? entries[0][1] : 1;
    document.getElementById("sectorBars").innerHTML = entries.map(function(e) {
      return '<div class="bar-row"><div class="bar-head"><span>' + esc(e[0]) + '</span><span>' + e[1] + ' rekod</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + Math.round((e[1] / maxVal) * 100) + '%"></div></div></div>';
    }).join("") || '<p style="color:#64748b;">Tiada data.</p>';
  };

  window.handleAddFeedback = function(e) {
    e.preventDefault();
    if (isSupabaseMode) {
      backendApi.addSpadeFeedback({
        nama: document.getElementById("fbNama").value.trim(),
        penarafan: document.getElementById("fbRate").value,
        ulasan: document.getElementById("fbUlasan").value.trim()
      }).then(function() {
        document.getElementById("fbNama").value = "";
        document.getElementById("fbUlasan").value = "";
        showStatus("Terima kasih. Maklum balas berjaya disimpan.", "info");
        backendApi.getSpadeFeedback().then(function(fbs) { allFeedback = fbs; window.renderFeedbackList(); });
      }).catch(function(err) {
        showStatus("Maklum balas gagal disimpan: " + (err && err.message ? err.message : err), "error");
      });
      return;
    }
    google.script.run.withSuccessHandler(function() {
      document.getElementById("fbNama").value = ""; document.getElementById("fbUlasan").value = "";
      window.loadAllData(false);
    }).addFeedback({
      nama: document.getElementById("fbNama").value.trim(),
      penarafan: document.getElementById("fbRate").value,
      ulasan: document.getElementById("fbUlasan").value.trim()
    });
  };

  window.renderFeedbackList = function() {
    var el = document.getElementById("feedbackList");
    if (!el) return;
    el.innerHTML = allFeedback.length ? allFeedback.map(function(f) {
      return '<div style="padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">' +
        '<div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:700;"><span>' + esc(f.nama) + '</span><span>' + esc(f.tarikh) + '</span></div>' +
        '<p style="font-size:13px;color:#334155;margin-top:5px;">' + esc(f.ulasan) + '</p></div>';
    }).join("") : '<div style="font-size:13px;color:#64748b;">Belum ada maklum balas.</div>';
  };

  // === EKSPORT CSV ===
  window.exportCSV = function() {
    var sec = document.getElementById("expSector").value;
    var yr = document.getElementById("expYear").value;
    var rows = allRecords.filter(function(r) { return (sec === "ALL" || r.sektor === sec) && (yr === "ALL" || (r.mula || "").indexOf(yr) === 0); });
    if (!rows.length) { alert("Tiada rekod untuk sektor dan tahun dipilih."); return; }
    var csv = ["Tarikh Mula,Tarikh Tamat,Sektor,Tajuk,Tempat,Sasaran,Objektif,Dapatan,Tindak Susul,Suka"].concat(rows.map(function(r) {
      return [r.mula, r.tamat, r.sektor, r.tajuk, r.tempat, r.sasaran, r.penerangan, r.dapatan, r.tindansusul, r.likes].map(function(v) {
        return '"' + String(v || "").replace(/"/g, '""') + '"';
      }).join(",");
    })).join("\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" }));
    a.download = "SPaDe_PPD_Limbang_" + yr + ".csv";
    a.click();
  };

  // === PENJANA ONE PAGE REPORT (OPR) MENGIKUT SEKTOR (V5.11) ===
  window.openSingleOPR = function() {
    var select = document.getElementById("expRecord");
    if (!select || !select.value) {
      alert("Pilih satu rekod aktiviti dahulu untuk menjana OPR.");
      return;
    }
    window.openSectorOPR(select.value);
  };

  window.openSectorOPR = function(recordId) {
    var sec = document.getElementById("expSector").value;
    var yr = document.getElementById("expYear").value;
    var rows = allRecords.filter(function(r) {
      return recordId != null
        ? String(r.id) === String(recordId)
        : (sec === "ALL" || r.sektor === sec) && (yr === "ALL" || (r.mula || "").indexOf(yr) === 0);
    }).sort(function(a, b) {
      return String(b.mula || "").localeCompare(String(a.mula || ""));
    });

    if (!rows.length) {
      alert("Tiada rekod ditemui untuk menjana One Page Report bagi pilihan ini.");
      return;
    }

    var secLabel = sec === "ALL" ? "Semua Sektor" : sec;
    var yrLabel = yr === "ALL" ? "Semua Tahun" : yr;
    document.getElementById("magTitleBar").textContent = recordId != null
      ? "📄 One Page Report (OPR) — 1 Rekod"
      : "📄 One Page Report (OPR) — " + secLabel + " (" + yrLabel + ") • " + rows.length + " Helaian";

    var html = rows.map(function(r, idx) {
      var imgs = parseImages(r.pic).slice(0, 4);
      var tarikhStr = r.mula || "-";
      if (r.tamat && r.tamat !== r.mula) tarikhStr += " hingga " + r.tamat;
      var refNo = "OPR-" + ("0" + (idx + 1)).slice(-2) + "/" + ((r.mula || yrLabel).slice(0, 4));
      var gClass = imgs.length <= 1 ? "g1" : (imgs.length === 2 ? "g2" : (imgs.length === 3 ? "g3" : "g4"));

      var galleryHTML = imgs.length
        ? '<div class="opr-gallery-grid ' + gClass + '">' + imgs.map(function(u, k) {
            return '<div class="opr-photo-card"><img src="' + esc(u) + '" onerror="this.src=\'' + FALLBACK_IMG + '\'"></div>';
          }).join("") + '</div>'
        : '<div style="flex:1;border:1px dashed #cbd5e1;border-radius:10px;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:8.5pt;">Tiada lampiran gambar direkodkan untuk program ini.</div>';

      return '<section class="a4-page opr-page">' +
        '<div class="opr-banner">' +
          '<div>' +
            '<div class="opr-kicker">PEJABAT PENDIDIKAN DAERAH LIMBANG • SARAWAK</div>' +
            '<div class="opr-main-heading">ONE PAGE REPORT (OPR)</div>' +
            '<div class="opr-sub-heading">' + esc(r.sektor) + '</div>' +
          '</div>' +
          '<div class="opr-ref-box">' +
            '<div style="font-size:6.2pt;letter-spacing:0.12em;opacity:0.85;">RUJUKAN LAPORAN</div>' +
            '<div style="font-size:10.5pt;font-weight:900;color:#fde68a;margin-top:0.5mm;">' + esc(refNo) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="opr-title-block">' +
          '<div class="opr-title-lbl">NAMA PROGRAM / AKTIVITI</div>' +
          '<div class="opr-prog-title">' + esc(r.tajuk) + '</div>' +
        '</div>' +
        '<div class="opr-meta-grid">' +
          '<div class="opr-meta-cell"><div class="opr-meta-k">Sektor / Unit Penganjur</div><div class="opr-meta-v">' + esc(r.sektor) + '</div></div>' +
          '<div class="opr-meta-cell"><div class="opr-meta-k">Tarikh Pelaksanaan</div><div class="opr-meta-v">📅 ' + esc(tarikhStr) + '</div></div>' +
          '<div class="opr-meta-cell"><div class="opr-meta-k">Tempat / Platform</div><div class="opr-meta-v">📍 ' + esc(r.tempat || "-") + '</div></div>' +
        '</div>' +
        '<div class="opr-sec-head">Ringkasan & Impak Pelaksanaan</div>' +
        '<div class="opr-summary-box">' + [['Sasaran', r.sasaran], ['Objektif', r.penerangan], ['Dapatan', r.dapatan], ['Tindak Susul', r.tindansusul]].filter(function(item) { return item[1]; }).map(function(item) { return '<p><strong>' + esc(item[0]) + ':</strong><br>' + esc(item[1]) + '</p>'; }).join('') + '</div>' +
        '<div class="opr-gallery-wrap">' +
          '<div class="opr-sec-head">Dokumentasi Bergambar</div>' +
          galleryHTML +
        '</div>' +
        '<div class="opr-sign-row">' +
          '<div><strong>Disediakan oleh:</strong><div class="opr-sign-line"></div><div style="margin-top:1.5mm;font-size:6.8pt;">Penyelaras Program / ' + esc(r.sektor) + '</div></div>' +
          '<div><strong>Disahkan oleh:</strong><div class="opr-sign-line"></div><div style="margin-top:1.5mm;font-size:6.8pt;">Pegawai Pendidikan Daerah / Ketua Sektor</div></div>' +
        '</div>' +
        '<div class="page-footer"><span>ONE PAGE REPORT • SPaDe PPD LIMBANG</span><span class="page-num-pill">OPR ' + ("0" + (idx + 1)).slice(-2) + ' / ' + ("0" + rows.length).slice(-2) + '</span></div>' +
      '</section>';
    }).join("");

    document.getElementById("magViewport").innerHTML = html;
    document.getElementById("magazineOverlay").classList.add("open");
  };

  // === BULETIN BOOK SUKU TAHUNAN ===
  function getQuarterRecords(qObj, year) {
    return allRecords.filter(function(r) {
      if (!r.mula) return false;
      var p = r.mula.split("-");
      return p.length >= 2 && p[0] === String(year) && qObj.monthNums.indexOf(parseInt(p[1], 10)) > -1;
    }).sort(function(a, b) {
      var sa = SECTOR_ORDER.indexOf(a.sektor); if (sa === -1) sa = 99;
      var sb = SECTOR_ORDER.indexOf(b.sektor); if (sb === -1) sb = 99;
      return sa !== sb ? (sa - sb) : String(b.mula).localeCompare(String(a.mula));
    });
  }

  window.renderBookshelf = function() {
    var yearSelect = document.getElementById("bookYearSelect");
    var bookshelf = document.getElementById("bookshelfGrid");
    if (!yearSelect || !bookshelf) return;
    var year = yearSelect.value || String(new Date().getFullYear());
    bookshelf.innerHTML = QUARTERS.map(function(q) {
      var recs = getQuarterRecords(q, year);
      var lead = recs.find(function(r) { return parseImages(r.pic).length; }) || recs[0];
      var image = lead ? (parseImages(lead.pic)[0] || FALLBACK_IMG) : FALLBACK_IMG;
      var leadTitle = lead ? lead.tajuk : "Sorotan program pendidikan";
      var openHandler = recs.length ? ' onclick="window.selectQuarterlyBook(this,\'' + q.key + '\',\'' + year + '\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();window.selectQuarterlyBook(this,\'' + q.key + '\',\'' + year + '\')}" tabindex="0" role="button"' : ' aria-disabled="true"';
      return '<article class="book-card"' + openHandler + ' aria-label="' + q.vol + ' ' + year + ', ' + recs.length + ' sorotan program">' +
        '<div class="book-cover" style="--book-accent:' + q.primary + '"><div class="book-cover-art"><img src="' + esc(image) + '" alt="" onerror="this.src=\'' + FALLBACK_IMG + '\'"></div><div class="book-cover-shade"></div>' +
        '<div class="book-cover-content"><div class="book-cover-top"><span>PPD LIMBANG<br>ARKIB DIGITAL</span><span class="book-ed-tag">' + q.vol + '<br>' + year + '</span></div>' +
        '<div class="book-cover-middle"><div class="book-overline">SOROTAN SUKU TAHUNAN</div><div class="book-title">eBuletin<br><span>' + q.months + '</span></div><div class="book-lead-title">' + esc(leadTitle) + '</div></div>' +
        '<div class="book-cover-footer"><span class="book-record-count">' + recs.length + '<small>PROGRAM</small></span><span class="book-open-label">' + (recs.length ? 'BUKA EDISI <b>↗</b>' : 'EDISI BELUM DIISI') + '</span></div></div></div></article>';
    }).join("");
  };

  window.selectQuarterlyBook = function(card, qKey, year) {
    if (!card || card.getAttribute("aria-disabled") === "true" || card.classList.contains("is-opening")) return;
    card.classList.add("is-opening");
    window.setTimeout(function() {
      card.classList.remove("is-opening");
      window.openQuarterlyBuletinBook(qKey, year);
    }, 540);
  };

  window.openQuarterlyBuletinBook = function(qKey, year) {
    var qObj = QUARTERS.find(function(q) { return q.key === qKey; }) || QUARTERS[0];
    var recs = getQuarterRecords(qObj, year);
    if (!recs.length) return;
    activeMagContext = { qObj: qObj, year: year, recs: recs };
    document.getElementById("magTitleBar").textContent = "📖 eBuletin " + qObj.vol + " (" + qObj.months + " " + year + ") • " + recs.length + " Sorotan";
    document.getElementById("magazineOverlay").classList.add("open");
    window.rerenderMagazine();
  };

  window.closeMagazine = function() { document.getElementById("magazineOverlay").classList.remove("open"); };
  window.rerenderMagazine = function() {
    if (!activeMagContext) return;
    var qObj = activeMagContext.qObj, year = activeMagContext.year, recs = activeMagContext.recs;
    var cssVars = "--ed-primary:" + qObj.primary + ";--ed-dark:" + qObj.dark + ";--ed-soft:" + qObj.soft + ";";
    var issueNo = String(qObj.vol || "").replace(/\D/g, "").slice(-2) || "01";
    var covHTML = '<section class="a4-page cover-page editorial-cover" style="' + cssVars + '">' +
      '<div class="cover-art-grid"></div><div class="cover-orbit cover-orbit-one"></div><div class="cover-orbit cover-orbit-two"></div>' +
      '<div class="cover-publisher"><span class="cover-monogram">S</span><span>PEJABAT PENDIDIKAN DAERAH LIMBANG<br>ARKIB DIGITAL · SARAWAK</span></div>' +
      '<div class="cover-issue"><span>EDISI SUKU TAHUN</span><strong>' + issueNo + '</strong><small>' + year + '</small></div>' +
      '<div class="cover-title-block"><span class="cover-overline">JURNAL PROGRAM & WARGA PENDIDIKAN</span><h1>eBuletin<span>Limbang</span></h1><p>' + qObj.months + ' ' + year + '</p></div>' +
      '<div class="cover-artwork" aria-hidden="true"><svg viewBox="0 0 440 500" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="coverGlass" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#3ec8ee" stop-opacity=".27"/><stop offset="1" stop-color="#9184ff" stop-opacity=".12"/></linearGradient></defs><circle cx="218" cy="246" r="188" fill="#31d6ee" opacity=".08"/><circle cx="218" cy="246" r="154" fill="none" stroke="#75ddff" stroke-opacity=".3"/><path d="M20 115h58l30 30M340 76h44v44m-4 239h-49l-25 25M46 343h42" fill="none" stroke="#54dbee" stroke-opacity=".65" stroke-width="2"/><circle cx="20" cy="115" r="5" fill="#ffca72"/><circle cx="384" cy="76" r="5" fill="#ffca72"/><circle cx="46" cy="343" r="5" fill="#ffca72"/><rect x="62" y="64" width="316" height="370" rx="20" fill="url(#coverGlass)" stroke="#8feaff" stroke-opacity=".7" stroke-width="2"/><path d="M82 116h276" stroke="#8feaff" stroke-opacity=".45"/><circle cx="91" cy="91" r="5" fill="#ff708c"/><circle cx="108" cy="91" r="5" fill="#ffca72"/><circle cx="125" cy="91" r="5" fill="#69e5c5"/><rect x="92" y="141" width="255" height="34" rx="8" fill="#0c2852" fill-opacity=".75" stroke="#76dff4" stroke-opacity=".5"/><text x="109" y="163" fill="#d8f7ff" font-family="Arial,sans-serif" font-size="12" font-weight="700" letter-spacing="2">ARKIB PENDIDIKAN DIGITAL</text><path d="M112 258c36-29 70-34 107-8 38-26 74-21 109 8v99c-36-21-72-22-109 0-37-22-72-21-107 0z" fill="#0d2853" stroke="#67e3f0" stroke-width="2.5"/><path d="M219 250v107" stroke="#7ae7ed" stroke-width="2"/><path d="M129 281c24-10 48-8 69 2m-69 19c24-10 48-8 69 2m43-21c22-10 45-11 69-2m-69 21c22-10 45-11 69-2" fill="none" stroke="#8feaff" stroke-width="3" stroke-linecap="round"/><path d="M111 390h220" stroke="#75dff0" stroke-opacity=".55"/><rect x="113" y="402" width="78" height="7" rx="3.5" fill="#51d9e6"/><rect x="201" y="402" width="57" height="7" rx="3.5" fill="#8c91ff"/><rect x="268" y="402" width="62" height="7" rx="3.5" fill="#ffca72"/><path d="M44 190h38m276 92h40M33 277h48m266-158h52" stroke="#58d9ee" stroke-opacity=".65" stroke-width="2"/></svg></div>' +
      '<div class="cover-art-label"><span>JURNAL&nbsp; / &nbsp;ARKIB DIGITAL</span></div>' +
      '<div class="cover-bottom"><span><b>' + recs.length + '</b> PROGRAM DIDOKUMENTASI</span><span>PPD LIMBANG&nbsp; / &nbsp;SARAWAK</span></div></section>';

    var pages = recs.map(function(rec, idx) { return [{ rec: rec, idx: idx }]; });

    var needsCont = recs.length > 16;
    var continuationCount = needsCont ? Math.ceil((recs.length - 16) / 24) : 0;
    var firstArtPg = 3 + continuationCount;
    var pageMap = {}, secMap = {};
    pages.forEach(function(items, pageIndex) {
      items.forEach(function(item) { pageMap[item.idx] = firstArtPg + pageIndex; });
    });
    recs.forEach(function(rec, index) {
      var sector = rec.sektor || "Lain-lain";
      var pageNo = pageMap[index] || firstArtPg;
      if (!secMap[sector]) secMap[sector] = { count: 0, min: pageNo, max: pageNo };
      secMap[sector].count++;
      secMap[sector].min = Math.min(secMap[sector].min, pageNo);
      secMap[sector].max = Math.max(secMap[sector].max, pageNo);
    });
    var activeSecs = Object.keys(secMap);
    var dirHTML = '<section class="directory-block"><div class="directory-heading"><span>INDEKS SEKTOR</span><strong>' + activeSecs.length + ' UNIT</strong></div><div class="directory-grid">' +
      activeSecs.map(function(sector) {
        var data = secMap[sector];
        var range = data.min === data.max ? ("m/s " + data.min) : ("m/s " + data.min + "–" + data.max);
        return '<div class="directory-item"><span>' + esc(sector) + '</span><strong>' + data.count + '</strong><small>' + range + '</small></div>';
      }).join("") + '</div></section>';

    function tocRow(rec, index) {
      return '<article class="toc-entry"><span class="toc-number">' + ("0" + (index + 1)).slice(-2) + '</span><div class="toc-entry-copy"><span>' + esc(rec.sektor || "Lain-lain") + '</span><strong>' + esc(rec.tajuk) + '</strong></div><span class="toc-entry-page">' + ("0" + (pageMap[index] || firstArtPg)).slice(-2) + '</span></article>';
    }
    var indexHighlights = recs.filter(function(rec) { return parseImages(rec.pic).length > 0; }).slice(0, 2);
    var indexShowcaseHTML = indexHighlights.length
      ? '<aside class="index-showcase" aria-label="Sorotan bergambar">' + indexHighlights.map(function(rec, i) {
          return '<article class="index-highlight"><img src="' + esc(parseImages(rec.pic)[0]) + '" alt="" loading="lazy" onerror="this.src=\'' + FALLBACK_IMG + '\'"><div class="index-highlight-copy"><span>' + (i === 0 ? 'SOROTAN MUKA DEPAN' : 'CERITA PILIHAN') + ' · ' + esc(rec.sektor || 'PROGRAM') + '</span><strong>' + esc(rec.tajuk) + '</strong></div></article>';
        }).join("") + '</aside>'
      : '<aside class="index-showcase"><div class="index-highlight index-highlight-copy"><span>ARKIB PENDIDIKAN LIMBANG</span><strong>Program, warga dan pencapaian daerah</strong></div><div class="index-highlight index-highlight-copy"><span>EDISI ' + qObj.vol + '</span><strong>' + qObj.months + ' ' + year + '</strong></div></aside>';
    var firstIndexLimit = needsCont ? 16 : recs.length;
    var html = covHTML +
      '<section class="a4-page index-page" style="' + cssVars + '"><div class="index-topline"><span>PPD LIMBANG&nbsp; / &nbsp;ARKIB DIGITAL</span><span>' + qObj.vol + ' · ' + year + '</span></div>' +
      '<div class="index-intro"><div><span class="index-overline">DALAM EDISI INI</span><h2>Isi<br>Kandungan</h2><p>Rekod program dan cerita komuniti pendidikan Limbang.</p></div>' +
      '<div class="index-stat"><strong>' + recs.length + '</strong><span>PROGRAM<br>DIKONGSI</span><i>' + activeSecs.length + ' sektor</i></div></div>' +
      '<div class="index-layout"><div class="toc-list" style="--toc-rows:' + Math.max(1, Math.ceil(firstIndexLimit / 2)) + '">' + recs.slice(0, firstIndexLimit).map(function(rec, i) { return tocRow(rec, i); }).join("") + '</div>' + indexShowcaseHTML + '</div>' +
      (!needsCont ? dirHTML : '') +
      '<div class="index-footer"><span>eBULETIN LIMBANG</span><span>02</span></div></section>';

    if (needsCont) {
      var remaining = recs.slice(firstIndexLimit);
      for (var offset = 0; offset < remaining.length; offset += 24) {
        var chunk = remaining.slice(offset, offset + 24);
        var lastIndexPage = offset + 24 >= remaining.length;
        var indexPageNo = 3 + Math.floor(offset / 24);
        html += '<section class="a4-page index-page continuation-page" style="' + cssVars + '"><div class="index-topline"><span>ARKIB DIGITAL&nbsp; / &nbsp;INDEKS SAMBUNGAN</span><span>' + qObj.vol + ' · ' + year + '</span></div>' +
          '<div class="continuation-title"><span>ISI KANDUNGAN</span><h2>Sambungan<span>.</span></h2><p>Senarai penuh program edisi ' + qObj.months + '</p></div>' +
          '<div class="toc-list continuation-list" style="--toc-rows:' + Math.max(1, Math.ceil(chunk.length / 2)) + '">' + chunk.map(function(rec, i) { return tocRow(rec, firstIndexLimit + offset + i); }).join("") + '</div>' +
          (lastIndexPage ? dirHTML : '') +
          '<div class="index-footer"><span>eBULETIN LIMBANG&nbsp; / &nbsp;' + qObj.vol + '</span><span>' + ("0" + indexPageNo).slice(-2) + '</span></div></section>';
      }
    }

    pages.forEach(function(items, pageIndex) {
      var pageNo = firstArtPg + pageIndex;
      var count = items.length;
      var pageLayout = ["layout-photo-right", "layout-photo-left", "layout-photo-top", "layout-photo-bottom"][pageIndex % 4];
      var stories = items.map(function(item) {
        var rec = item.rec;
        var images = parseImages(rec.pic);
        var media = images.length
          ? '<div class="story-media ' + (images.length > 8 ? 'image-count-many' : 'image-count-' + images.length) + '">' + images.map(function(url, imageIndex) {
              return '<div class="story-image image-' + (imageIndex + 1) + '"><img src="' + esc(url) + '" alt="Foto program ' + (imageIndex + 1) + '" loading="lazy" onload="var a=this.closest(\'.mag-art\');if(a){var imgs=a.querySelectorAll(\'.story-image img\'),land=0,port=0;imgs.forEach(function(i){if(i.complete){if(i.naturalWidth>i.naturalHeight*1.15)land++;else if(i.naturalHeight>i.naturalWidth*1.15)port++;}});if(land>imgs.length/2)a.classList.add(\'photo-landscape\');else if(port>imgs.length/2)a.classList.add(\'photo-portrait\');}" onerror="this.src=\'' + FALLBACK_IMG + '\'"></div>';
            }).join("") + '<span class="story-image-count">' + images.length + ' FOTO</span></div>'
          : '<div class="story-media story-no-image"><span>' + ("0" + (item.idx + 1)).slice(-2) + '</span><small>CATATAN<br>PROGRAM</small></div>';
        var description = (rec.penerangan || "").trim();
        return '<article class="mag-art"><div class="story-copy"><div class="story-kicker"><span>' + esc(rec.sektor || "Lain-lain") + '</span><span>NO. ' + ("0" + (item.idx + 1)).slice(-2) + '</span></div>' +
          '<h2 class="story-title">' + esc(rec.tajuk) + '</h2><div class="story-meta"><span>' + esc(rec.mula || "Tarikh tidak dinyatakan") + '</span><span>' + esc(rec.tempat || "Tempat tidak dinyatakan") + '</span></div>' +
          '<div class="story-text">' + esc(description || "Maklumat program belum disertakan.") + '</div></div>' + media + '</article>';
      }).join("");
      html += '<section class="a4-page story-page ' + pageLayout + '" style="' + cssVars + '"><div class="story-running-head"><span><b>SPaDe</b>&nbsp; / &nbsp;JURNAL PENDIDIKAN LIMBANG</span><span>' + qObj.vol + ' · ' + qObj.months.toUpperCase() + ' ' + year + '</span></div>' +
        '<div class="story-page-heading"><span>CATATAN PROGRAM&nbsp; / &nbsp;' + ("0" + (pageIndex + 1)).slice(-2) + '</span><span>CERITA ' + ("0" + (pageIndex + 1)).slice(-2) + ' / ' + recs.length + '</span></div>' +
        '<div class="articles-stack count-' + count + '">' + stories + '</div>' +
        '<div class="story-page-footer"><span>PEJABAT PENDIDIKAN DAERAH LIMBANG · SARAWAK</span><strong>' + ("0" + pageNo).slice(-2) + '</strong></div></section>';
    });
    document.getElementById("magViewport").innerHTML = html;
  };
  window.handleAuthAction = async function() {
    if (!isSupabaseMode) { showStatus("Supabase backend tidak dapat dimuatkan. Buka laman melalui HTTP/HTTPS dan pastikan Internet tersedia.", "error"); return; }
    if (authUser) {
      try { await backendApi.logOut(); showStatus("Anda telah log keluar.", "info"); }
      catch (err) { showStatus("Log keluar gagal: " + err.message, "error"); }
      return;
    }
    document.getElementById("staffLoginModal").classList.add("open");
  };

  window.handleStaffLogin = async function(e) {
    e.preventDefault();
    var btn = document.getElementById("staffLoginSubmit");
    var error = document.getElementById("staffLoginError");
    btn.disabled = true; error.textContent = "";
    try {
      await backendApi.signIn(document.getElementById("staffEmail").value, document.getElementById("staffPassword").value);
      document.getElementById("staffLoginModal").classList.remove("open");
      document.getElementById("staffEmail").value = "";
      document.getElementById("staffPassword").value = "";
    } catch (err) {
      var message = err.code === "auth/invalid-credential" || err.code === "auth/wrong-password" ? "E-mel atau kata laluan tidak tepat." :
        err.code === "auth/unauthorized-domain" ? "Domain laman belum dibenarkan dalam Supabase Auth." :
        err.code === "auth/operation-not-allowed" ? "Log masuk Email/Password belum diaktifkan." : "Log masuk gagal: " + (err.message || "semak akaun dan tetapan Supabase Auth.");
      error.textContent = message;
    } finally { btn.disabled = false; }
  };

  if (isSupabaseMode) {
    backendApi.subscribeAuth(async function(user) {
      authUser = user; isStaffUser = false;
      if (user) {
        try { isStaffUser = await backendApi.isStaff(user); }
        catch (err) { console.warn("Pengesahan staf gagal.", err); }
      }
      var authButton = document.getElementById("authButton");
      authButton.textContent = user ? "Log keluar staf" : "Log masuk staf";
      if (user && !isStaffUser) showStatus("Akaun ini belum diberikan akses staf. Semak jadual staff dalam Supabase.", "error");
      else if (user) showStatus("Log masuk staf berjaya.", "info");
      window.renderAdminTable();
      window.loadAllData(true);
    });
  }

  try {
    window.loadAllData(true);
  } catch (e) {
    showStatus("Ralat permulaan skrip: " + e.message, "error");
  }
})();
