(() => {
  const modal = document.querySelector("#booking-modal");
  const modalClose = document.querySelector(".modal-close");
  const bookingForm = document.querySelector("#booking-form");
  const formView = document.querySelector(".booking-form-view");
  const confirmationView = document.querySelector(".booking-confirmation");
  const serviceSelect = document.querySelector("#service-select");
  const categorySelect = document.querySelector("#client-category");
  const dateInput = document.querySelector("#booking-date");
  const timeInput = document.querySelector("#booking-time");
  const bookingError = document.querySelector("#booking-error");
  const submitButton = document.querySelector(".submit-booking");
  const localBookingsKey = "shelly-braids-bookings";
  let lastFocusedElement = null;

  const localDate = new Date();
  const today = new Date(localDate.getTime() - localDate.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  dateInput.min = today;

  class ApiUnavailableError extends Error {}

  async function apiRequest(path, { method = "GET", headers = {}, body } = {}) {
    if (window.location.protocol === "file:") {
      throw new ApiUnavailableError("The booking API is unavailable when the page is opened as a file.");
    }

    let response;
    try {
      response = await fetch(path, {
        method,
        headers: {
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...headers,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch (error) {
      if (error instanceof TypeError) {
        throw new ApiUnavailableError("The booking API is unreachable.");
      }
      throw error;
    }

    if (response.status === 404 || response.status === 405) {
      throw new ApiUnavailableError("The booking API is not deployed on this host.");
    }

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || `Booking API request failed (${response.status}).`);
    }
    return data;
  }

  function readLocalBookings() {
    const saved = localStorage.getItem(localBookingsKey);
    if (!saved) return [];
    const bookings = JSON.parse(saved);
    if (!Array.isArray(bookings)) {
      throw new Error("Local booking data is invalid. Clear this browser's saved test bookings.");
    }
    return bookings;
  }

  function createLocalReference() {
    const bytes = window.crypto.getRandomValues(new Uint8Array(2));
    return `SB-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  }

  function clearTimeSelection() {
    timeInput.value = "";
    document.querySelectorAll(".time-pill").forEach((pill) => {
      pill.classList.remove("selected");
      pill.setAttribute("aria-pressed", "false");
    });
  }

  function setBookedSlots(bookedSlots) {
    document.querySelectorAll(".time-pill").forEach((pill) => {
      const booked = bookedSlots.includes(pill.dataset.time);
      pill.disabled = booked;
      pill.title = booked ? "This time is already booked." : "";
      pill.setAttribute("aria-label", booked ? `${pill.dataset.time}, already booked` : pill.dataset.time);
    });
  }

  async function loadAvailableSlots() {
    clearTimeSelection();
    bookingError.textContent = "";
    if (!dateInput.value) {
      setBookedSlots([]);
      return;
    }

    const requestedDate = dateInput.value;
    setBookedSlots(Array.from(document.querySelectorAll(".time-pill"), (pill) => pill.dataset.time));
    bookingError.textContent = "Checking available times…";
    try {
      let bookedSlots;
      try {
        const result = await apiRequest(`/api/bookings?date=${encodeURIComponent(requestedDate)}`);
        if (!Array.isArray(result.bookedSlots)) {
          throw new Error("The booking API returned an invalid availability response.");
        }
        bookedSlots = result.bookedSlots;
      } catch (error) {
        if (!(error instanceof ApiUnavailableError)) throw error;
        bookedSlots = readLocalBookings()
          .filter((booking) => booking.booking_date === requestedDate && ["Pending", "Confirmed"].includes(booking.status))
          .map((booking) => booking.booking_time);
      }

      if (dateInput.value !== requestedDate) return;
      setBookedSlots(bookedSlots);
      bookingError.textContent = "";
    } catch (error) {
      if (dateInput.value !== requestedDate) return;
      setBookedSlots(Array.from(document.querySelectorAll(".time-pill"), (pill) => pill.dataset.time));
      bookingError.textContent = `Couldn't check availability: ${error.message}`;
    }
  }

  dateInput.addEventListener("change", loadAvailableSlots);

  function openBooking(service) {
    lastFocusedElement = document.activeElement;
    bookingForm.reset();
    clearTimeSelection();
    setBookedSlots([]);
    confirmationView.hidden = true;
    formView.hidden = false;
    bookingError.textContent = "";
    if (service) {
      const option = Array.from(serviceSelect.options).find((item) => item.value === service);
      if (option) serviceSelect.value = option.value;
      if (/men's/i.test(service)) categorySelect.value = "Men";
      else if (/kids/i.test(service)) categorySelect.value = "Child";
      else categorySelect.value = "Women";
    }
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    window.setTimeout(() => categorySelect.focus(), 80);
  }

  function closeBooking() {
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
    if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
      lastFocusedElement.focus();
    }
  }

  document.querySelectorAll("[data-booking]").forEach((button) => {
    button.addEventListener("click", () => openBooking(button.dataset.service));
  });

  modalClose.addEventListener("click", closeBooking);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeBooking();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modal.classList.contains("open")) closeBooking();
  });

  document.querySelectorAll(".time-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".time-pill").forEach((item) => {
        item.classList.remove("selected");
        item.setAttribute("aria-pressed", "false");
      });
      pill.classList.add("selected");
      pill.setAttribute("aria-pressed", "true");
      timeInput.value = pill.dataset.time;
      bookingError.textContent = "";
    });
  });

  bookingForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!bookingForm.reportValidity()) return;
    if (!timeInput.value) {
      bookingError.textContent = "Please choose an available time slot.";
      document.querySelector(".time-field").scrollIntoView({ block: "nearest", behavior: "smooth" });
      return;
    }

    const formData = new FormData(bookingForm);
    const name = String(formData.get("name")).trim();
    const bookingPayload = {
      client_category: String(formData.get("category")),
      service: String(formData.get("service")),
      booking_date: String(formData.get("date")),
      booking_time: String(formData.get("time")),
      client_name: name,
      client_phone: String(formData.get("phone")).trim(),
      client_email: String(formData.get("email")).trim(),
      notes: String(formData.get("notes") || "").trim(),
    };
    submitButton.disabled = true;
    bookingError.textContent = "";

    let booking;
    let localOnly = false;
    try {
      try {
        const result = await apiRequest("/api/bookings", { method: "POST", body: bookingPayload });
        booking = result.booking;
        if (!booking || !booking.reference_id) {
          throw new Error("The booking API returned an invalid booking confirmation.");
        }
      } catch (error) {
        if (!(error instanceof ApiUnavailableError)) throw error;
        booking = {
          ...bookingPayload,
          reference_id: createLocalReference(),
          status: "Pending",
          created_at: new Date().toISOString(),
        };
        localStorage.setItem(localBookingsKey, JSON.stringify([...readLocalBookings(), booking]));
        localOnly = true;
      }

      const date = new Date(`${bookingPayload.booking_date}T12:00:00`);
      const formattedDate = new Intl.DateTimeFormat("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(date);
    const summary = document.querySelector(".confirmation-summary");
    const safeText = (value) => {
      const span = document.createElement("span");
      span.textContent = value;
      return span;
    };
    const addSummaryLine = (label, value) => {
      summary.append(safeText(label), document.createTextNode(value), document.createElement("br"));
    };

      summary.replaceChildren(safeText("Appointment details"), document.createElement("br"));
      addSummaryLine("Category: ", bookingPayload.client_category);
      addSummaryLine("Style: ", bookingPayload.service);
      addSummaryLine("Date & time: ", `${formattedDate} at ${bookingPayload.booking_time}`);
      addSummaryLine("Phone: ", bookingPayload.client_phone);
      addSummaryLine("Email: ", bookingPayload.client_email);
      addSummaryLine("Hair notes: ", bookingPayload.notes || "None provided");
      document.querySelector(".confirm-name").textContent = name;
      document.querySelector(".reference-number").textContent = `REFERENCE: ${booking.reference_id}`;
      const confirmationCopy = document.querySelector(".confirmation-copy");
      const clientName = document.createElement("strong");
      clientName.textContent = name;
      confirmationCopy.replaceChildren(
        document.createTextNode("Thanks, "),
        clientName,
        document.createTextNode(
          localOnly
            ? "! This test booking is saved only in this browser; it has not been sent to the salon."
            : "! Your booking is registered on this website and is pending salon confirmation."
        )
      );
      formView.hidden = true;
      confirmationView.hidden = false;
      confirmationView.querySelector(".modal-done").focus();
    } catch (error) {
      bookingError.textContent = `Couldn't register your booking: ${error.message}`;
    } finally {
      submitButton.disabled = false;
    }
  });

  document.querySelector(".another-booking").addEventListener("click", () => {
    bookingForm.reset();
    clearTimeSelection();
    bookingError.textContent = "";
    document.querySelectorAll(".time-pill").forEach((pill) => {
      pill.classList.remove("selected");
      pill.setAttribute("aria-pressed", "false");
    });
    confirmationView.hidden = true;
    formView.hidden = false;
    categorySelect.focus();
  });
  document.querySelector(".modal-done").addEventListener("click", closeBooking);

  const menuToggle = document.querySelector(".menu-toggle");
  const mainNav = document.querySelector(".main-nav");
  menuToggle.addEventListener("click", () => {
    const expanded = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!expanded));
    menuToggle.setAttribute("aria-label", expanded ? "Open navigation" : "Close navigation");
    mainNav.classList.toggle("open", !expanded);
  });
  mainNav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      mainNav.classList.remove("open");
      menuToggle.setAttribute("aria-expanded", "false");
      menuToggle.setAttribute("aria-label", "Open navigation");
    });
  });

  document.querySelectorAll(".filter-button").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".filter-button").forEach((item) => item.classList.remove("selected"));
      button.classList.add("selected");
      document.querySelectorAll(".gallery-item").forEach((item) => {
        item.classList.toggle("is-hidden", button.dataset.filter !== "all" && item.dataset.category !== button.dataset.filter);
      });
    });
  });

  const reviewViewport = document.querySelector(".reviews-viewport");
  const reviewTrack = document.querySelector(".reviews-track");
  const reviewCards = Array.from(document.querySelectorAll(".review-card"));
  const reviewDots = Array.from(document.querySelectorAll(".review-dots .dot"));
  let reviewIndex = 0;

  function moveReviews(nextIndex) {
    const gap = parseFloat(getComputedStyle(reviewTrack).columnGap) || 0;
    const step = reviewCards[0].getBoundingClientRect().width + gap;
    const visibleCards = Math.max(1, Math.floor((reviewViewport.clientWidth + gap) / step));
    const maxIndex = Math.max(0, reviewCards.length - visibleCards);
    reviewIndex = Math.max(0, Math.min(nextIndex, maxIndex));
    reviewTrack.style.transform = `translateX(-${reviewIndex * step}px)`;
    reviewDots.forEach((dot, index) => dot.classList.toggle("active", index === (reviewIndex === 0 ? 0 : 1)));
  }

  document.querySelector(".review-prev").addEventListener("click", () => moveReviews(reviewIndex - 1));
  document.querySelector(".review-next").addEventListener("click", () => moveReviews(reviewIndex + 1));
  reviewDots.forEach((dot, index) => dot.addEventListener("click", () => moveReviews(index === 0 ? 0 : reviewCards.length - 1)));
  window.addEventListener("resize", () => moveReviews(reviewIndex));

  document.querySelector("#newsletter-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const emailInput = document.querySelector("#newsletter-email");
    const feedback = document.querySelector("#newsletter-feedback");
    if (!emailInput.reportValidity()) return;
    feedback.textContent = "You're on the list — look out for a little note from us.";
    emailInput.value = "";
  });
})();
