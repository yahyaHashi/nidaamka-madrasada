import React from 'react';
import { ArrowRight, BookOpenText, UserCheck } from 'lucide-react';

const DashboardCard = ({ title, description, onClick, icon }) => {
  const IconComponent = icon;

  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full rounded-3xl border border-[#d4af37]/60 bg-gradient-to-br from-[#1a4d2e] via-[#1f5d39] to-[#123723] p-6 text-left text-white shadow-xl transition hover:-translate-y-0.5 hover:shadow-2xl focus:outline-none focus:ring-4 focus:ring-[#d4af37]/35"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-[#d4af37]/70 bg-[#d4af37]/20">
          <IconComponent size={26} className="text-[#f4df95]" />
        </div>
        <ArrowRight
          size={20}
          className="mt-1 text-[#f4df95] transition group-hover:translate-x-1"
        />
      </div>
      <h3 className="mt-5 text-xl font-black leading-tight">{title}</h3>
      <p className="mt-2 text-sm font-semibold text-green-100/85">{description}</p>
    </button>
  );
};

const DashboardHome = ({ classLabel, onOpenAttendance, onOpenLessonProgress }) => (
  <section className="rounded-3xl border border-[#d4af37]/45 bg-white/95 p-4 shadow-xl shadow-[#1a4d2e]/10 md:p-6">
    <div className="rounded-2xl border border-[#d4af37]/35 bg-[#1a4d2e]/95 px-4 py-5 text-white md:px-5">
      <p className="text-xs font-black uppercase tracking-[0.24em] text-[#f4df95]">Main Hub</p>
      <h2 className="mt-2 text-2xl font-black leading-tight md:text-3xl">
        Dooro Hawsha Maanta
      </h2>
      <p className="mt-2 text-sm font-semibold text-green-100/90">
        Ka dooro xaadiriska ama dabagalka casharka adigoo hal gujin ku galaya.
      </p>
      {classLabel && (
        <p className="mt-3 inline-flex rounded-xl bg-[#d4af37] px-3 py-1 text-xs font-black text-[#1a4d2e]">
          {classLabel}
        </p>
      )}
    </div>

    <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
      <DashboardCard
        title="Xaadiriska Maalinlaha ah"
        description="Diiwaangeli joogitaanka ardayda maanta."
        icon={UserCheck}
        onClick={onOpenAttendance}
      />
      <DashboardCard
        title="Dabagalka Casharka"
        description="Qor suuradda, horumarka, iyo natiijada casharka."
        icon={BookOpenText}
        onClick={onOpenLessonProgress}
      />
    </div>
  </section>
);

export default DashboardHome;
