import { Link } from 'react-router-dom';
import { vnd } from '@salon/shared/format';
import type { SalonInfo } from '../lib/types';

export default function PolicyContent({ info }: { info: SalonInfo | null }) {
  const lockH = info?.cancelLockHours ?? 2;
  const grace = info?.graceMinutes ?? 15;
  const hotline = info?.hotline ?? 'the salon';
  const name = info?.name ?? 'Atelier Luxury Haircare';
  return (
    <div className="container page stack gap-32">
      <header className="stack gap-8">
        <div className="label">Policy</div>
        <h1>Booking and privacy policy</h1>
        <p className="muted lead">Applies to all appointments made online, by phone or at {name}{info ? ` (${info.address})` : ''}.</p>
      </header>
      <article className="policy__body card stack gap-28">
        <section id="dat-lich" className="stack gap-8"><h2 className="step-title">1. Booking, changes and cancellations</h2>
          <ul className="policy__list"><li>You can book without an account. Your appointment remains pending until reception confirms it.</li>
            <li>Members can change or cancel online up to {lockH} hours before the appointment. Within that time, call {hotline} for assistance.</li>
            <li>Opening hours are {info ? `${info.openTime}–${info.closeTime}` : '08:00–20:00'} daily. Times are offered when a qualified stylist and assistant are available.</li></ul></section>
        <section id="an-han" className="stack gap-8"><h2 className="step-title">2. Grace period</h2><p>We hold your appointment for {grace} minutes. After that, if you have not arrived and we cannot contact you, it is recorded as a no-show and the stylist may serve another customer.</p></section>
        <section id="dat-coc" className="stack gap-8"><h2 className="step-title">3. No-shows and deposits</h2><ul className="policy__list">
          <li>Long or chemical services, including colouring, bleaching, perms and straightening, require a deposit.</li><li>Online bookings less than {lockH} hours ahead require a deposit.</li>
          <li>Customers with two or more unannounced no-shows must pay a deposit for future bookings.</li><li>The deposit is {info ? `${info.depositRate}% of the estimate, with a minimum of ${vnd(info.depositMinAmount)}` : 'set by the salon'}, and is deducted from your bill. Reception provides transfer details after confirmation.</li><li>Deposits may not be refunded for an unannounced no-show.</li></ul></section>
        <section id="du-lieu" className="stack gap-8"><h2 className="step-title">4. Information collected</h2><p>We collect your name and phone number for bookings; your date of birth if provided; appointment, service and invoice history; hair notes and colour formulas; and feedback you send us. We do not collect payment card numbers, identity documents or your location.</p></section>
        <section id="muc-dich" className="stack gap-8"><h2 className="step-title">5. How information is used</h2><p>We use it to confirm and remind you of appointments, assign stylists, advise on services, issue invoices, apply member offers and handle feedback. We do not sell or share it with third parties for advertising.</p></section>
        <section id="ai-xem" className="stack gap-8"><h2 className="step-title">6. Who can access information</h2><p>Reception and the owner can access records needed for operations. Stylists and assistants can access information needed for assigned appointments. You can view your own profile, appointments, service history and feedback in your account. Staff use individual accounts and important actions are logged.</p></section>
        <section id="bao-mat" className="stack gap-8"><h2 className="step-title">7. Account security</h2><p>Passwords are stored as one-way hashes; salon staff cannot view them. If you forget yours, reception will call to verify your identity and issue a temporary password, which you must change at your next login.</p></section>
        <section id="quyen" className="stack gap-8"><h2 className="step-title">8. Your rights</h2><p>You can edit your name and date of birth in your account. Call {hotline} to request a phone number correction, export or deletion of personal data. Issued invoices may be retained for mandatory accounting periods. You can withdraw consent, which may prevent online booking. The salon follows applicable Vietnamese personal data protection laws.</p></section>
        <div className="row"><Link to="/dat-lich" className="btn btn-gold">Book an appointment</Link><Link to="/" className="btn btn-ghost">Home</Link></div>
      </article>
    </div>
  );
}
