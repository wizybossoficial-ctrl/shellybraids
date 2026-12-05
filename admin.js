(() => {
  const login = document.querySelector("#admin-login");
  const panel = document.querySelector("#admin-panel");
  const loginStatus = document.querySelector("#login-status");
  const statusMessage = document.querySelector("#admin-status");
  const list = document.querySelector("#booking-list");
  const count = document.querySelector("#booking-count");
  const statusFilter = document.querySelector("#status-filter");
  const dateFilter = document.querySelector("#date-filter");
  let adminPin = "";
  let bookings = [];

  function setMessage(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle("error", isError);
  }

  async function apiRequest(path, { method = "GET", body } = {}) {
    const response = await fetch(path, {
      method,
      headers: {
        Accept: "application/json",
        "x-admin-pin": adminPin,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || `Request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function textCell(label, value) {
    const wrapper = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    description.textContent = value || "—";
    wrapper.append(term, description);
    return wrapper;
  }

  function contactCell(label, value, href) {
    const wrapper = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    if (value) {
      const link = document.createElement("a");
      link.href = href;
      link.textContent = value;
      if (href.startsWith("https://")) {
        link.target = "_blank";
        link.rel = "noopener";
      }
      description.append(link);
    } else {
      description.textContent = "—";
    }
    wrapper.append(term, description);
    return wrapper;
  }

  function makeAction(label, status, secondary = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `admin-button${secondary ? " admin-button-secondary" : ""}`;
    button.dataset.status = status;
    button.textContent = label;
    return button;
  }

  function createBookingCard(booking) {
    const card = document.createElement("article");
    card.className = "admin-booking";

    const header = document.createElement("div");
    header.className = "admin-booking-head";
    const titleGroup = document.createElement("div");
    const name = document.createElement("h3");
    const reference = document.createElement("span");
    name.textContent = booking.client_name;
    reference.className = "admin-booking-ref";
    reference.textContent = booking.reference_id;
    titleGroup.append(name, reference);
    const badge = document.createElement("span");
    badge.className = "admin-booking-status";
    badge.dataset.status = booking.status;
    badge.textContent = booking.status;
    header.append(titleGroup, badge);

    const details = document.createElement("dl");
    details.className = "admin-booking-data";
    details.append(
      textCell("Category", booking.client_category),
      textCell("Service", booking.service),
      textCell("Appointment", `${booking.booking_date} · ${booking.booking_time}`),
      contactCell("Phone", booking.client_phone, `tel:${booking.client_phone}`),
      contactCell("Email", booking.client_email, `mailto:${booking.client_email}`),
      textCell("Hair notes", booking.notes)
    );

    const actions = document.createElement("div");
    actions.className = "admin-booking-actions";
    if (booking.status === "Pending") {
      actions.append(makeAction("Confirm", "Confirmed"), makeAction("Cancel", "Cancelled", true));
    } else if (booking.status === "Confirmed") {
      actions.append(makeAction("Complete", "Completed"), makeAction("Cancel", "Cancelled", true));
    }
    const digits = String(booking.client_phone || "").replace(/\D/g, "");
    if (digits) {
      const whatsapp = document.createElement("a");
      whatsapp.className = "admin-button admin-button-secondary";
      whatsapp.href = `https://wa.me/${digits}`;
      whatsapp.target = "_blank";
      whatsapp.rel = "noopener";
      whatsapp.textContent = "Message Client on WhatsApp";
      actions.append(whatsapp);
    }

    card.append(header, details, actions);
    return card;
  }

  function renderBookings() {
    const selectedStatus = statusFilter.value;
    const selectedDate = dateFilter.value;
    const visible = bookings.filter((booking) =>
      (selectedStatus === "All" || booking.status === selectedStatus) &&
      (!selectedDate || booking.booking_date === selectedDate)
    );
    count.textContent = `${visible.length} of ${bookings.length} booking${bookings.length === 1 ? "" : "s"}`;
    list.replaceChildren();
    if (!visible.length) {
      const empty = document.createElement("p");
      empty.className = "admin-empty";
      empty.textContent = "No bookings match these filters.";
      list.append(empty);
      return;
    }
    visible.forEach((booking) => list.append(createBookingCard(booking)));
  }

  async function loadBookings() {
    setMessage(statusMessage, "Loading bookings…");
    try {
      const result = await apiRequest("/api/bookings");
      if (!Array.isArray(result.bookings)) throw new Error("The API returned an invalid bookings list.");
      bookings = result.bookings;
      login.hidden = true;
      panel.hidden = false;
      setMessage(statusMessage, "");
      renderBookings();
    } catch (error) {
      if (error.status === 401) {
        adminPin = "";
        panel.hidden = true;
        login.hidden = false;
        setMessage(loginStatus, "That PIN was not accepted. Please try again.", true);
      } else {
        const target = panel.hidden ? loginStatus : statusMessage;
        setMessage(target, `Couldn't load bookings: ${error.message}`, true);
      }
    }
  }

  function unlockDashboard() {
    const enteredPin = window.prompt("Enter the SHELLY BRAIDS admin PIN:");
    if (enteredPin === null) return;
    adminPin = enteredPin.trim();
    if (!adminPin) {
      setMessage(loginStatus, "Enter a PIN to continue.", true);
      return;
    }
    setMessage(loginStatus, "Checking access…");
    loadBookings();
  }

  document.querySelector("#unlock-dashboard").addEventListener("click", unlockDashboard);
  document.querySelector("#refresh-bookings").addEventListener("click", loadBookings);
  statusFilter.addEventListener("change", renderBookings);
  dateFilter.addEventListener("change", renderBookings);

  list.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-status]");
    if (!button) return;
    const card = button.closest(".admin-booking");
    const booking = bookings.find((item) => item.reference_id === card.querySelector(".admin-booking-ref").textContent);
    if (!booking) return;

    const newStatus = button.dataset.status;
    button.disabled = true;
    setMessage(statusMessage, `Updating ${booking.reference_id}…`);
    try {
      const result = await apiRequest("/api/bookings", {
        method: "PATCH",
        body: { reference_id: booking.reference_id, status: newStatus },
      });
      if (!result.booking) throw new Error("The API did not return the updated booking.");
      bookings = bookings.map((item) => item.reference_id === booking.reference_id ? result.booking : item);
      setMessage(statusMessage, `${booking.reference_id} marked ${newStatus}.`);
      renderBookings();
    } catch (error) {
      if (error.status === 401) {
        adminPin = "";
        panel.hidden = true;
        login.hidden = false;
        setMessage(loginStatus, "Your session was not authorized. Enter the PIN again.", true);
      } else {
        button.disabled = false;
        setMessage(statusMessage, `Couldn't update booking: ${error.message}`, true);
      }
    }
  });

  unlockDashboard();
})();
