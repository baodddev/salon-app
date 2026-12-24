import { Link } from 'react-router-dom';
import { vnd } from '@salon/shared/format';
import {
  depositRatePercent,
  resolveSalonAddress,
  resolveSalonHotline,
} from '../lib/salon-data';
import type { Branch, SalonInfo } from '../lib/types';

export default function PolicyContent({
  info,
  branches = [],
}: {
  info: SalonInfo | null;
  branches?: Branch[];
}) {
  const lockH = info?.cancelLockHours ?? 2;
  const grace = info?.graceMinutes ?? 15;
  const hotline = resolveSalonHotline(info, branches) ?? 'the salon';
  const address = resolveSalonAddress(info, branches);
  const name = info?.name ?? 'Atelier Luxury Haircare';
  const pct = depositRatePercent(info?.depositRate);

  return (
    <div className="container page-shell stack-xl">
      <header className="stack-sm">
        <h1>Booking and privacy policy</h1>
        <p className="lead">
          Applies to appointments made online, by phone, or at {name}
          {address ? ` (${address})` : ''}.
        </p>
      </header>

      <article className="policy-body">
        <section id="dat-lich">
          <h2>1. Booking, changes and cancellations</h2>
          <ul>
            <li>You can book without an account. Your request stays pending until reception confirms it.</li>
            <li>
              Members can change or cancel online up to {lockH} hours before the appointment. Within that window, call{' '}
              <strong className="tabular">{hotline}</strong> for help.
            </li>
            <li>
              Opening hours are {info ? `${info.openTime} - ${info.closeTime}` : '08:00 - 20:00'} daily. Times appear only when a qualified stylist and assistant are free.
            </li>
          </ul>
        </section>

        <section id="an-han">
          <h2>2. Grace period</h2>
          <p>
            We hold your appointment for {grace} minutes. After that, if you have not arrived and cannot be reached, it is recorded as a no-show.
          </p>
        </section>

        <section id="dat-coc">
          <h2>3. No-shows and deposits</h2>
          <ul>
            <li>Long or chemical services (colour, bleaching, perms, straightening) require a deposit.</li>
            <li>Online bookings made less than {lockH} hours ahead require a deposit.</li>
            <li>Clients with two or more unannounced no-shows need a deposit for future bookings.</li>
            <li>
              The deposit is{' '}
              {info
                ? `${pct}% of the estimate, with a minimum of ${vnd(info.depositMinAmount)}`
                : 'set by the salon'}
              , and is deducted from your final bill. Reception sends transfer details after confirmation.
            </li>
            <li>Deposits may not be refunded for an unannounced no-show.</li>
          </ul>
        </section>

        <section id="du-lieu">
          <h2>4. Information collected</h2>
          <p>
            We collect your name and phone number for bookings, date of birth if provided, visit and invoice history, hair notes and colour formulas, and feedback you send. We do not collect card numbers, ID documents, or location data.
          </p>
        </section>

        <section id="muc-dich">
          <h2>5. How information is used</h2>
          <p>
            We use it to confirm and remind you of appointments, match stylists, advise on hair care, issue receipts, apply member offers, and resolve feedback. We never sell or share it for advertising.
          </p>
        </section>

        <section id="ai-xem">
          <h2>6. Who can access information</h2>
          <p>
            Reception and management access records needed for operations. Stylists and assistants see details for assigned appointments. You can view your own records on your Account page.
          </p>
        </section>

        <section id="bao-mat">
          <h2>7. Account security</h2>
          <p>
            Passwords are stored as one-way hashes; staff cannot view them. If you forget yours, reception verifies your identity by phone and issues a one-time temporary password.
          </p>
        </section>

        <section id="quyen">
          <h2>8. Your rights</h2>
          <p>
            You can update your name and birth date on your Account page. Call <strong className="tabular">{hotline}</strong> to update your phone number, export, or delete personal data. Issued invoices are retained as required by accounting regulations.
          </p>
        </section>

        <div className="cluster">
          <Link to="/dat-lich" className="btn btn-primary">
            Book now
          </Link>
          <Link to="/" className="btn btn-secondary">
            Home
          </Link>
        </div>
      </article>
    </div>
  );
}
