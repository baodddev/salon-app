import { useSalonData } from '../lib/salon-data';
import { useLanguage } from '../lib/language';
import PolicyVi from '../locales/policy-vi';
import PolicyEn from '../locales/policy-en';

export default function Policy() {
  const { info, branches } = useSalonData();
  const { language } = useLanguage();
  return language === 'vi' ? (
    <PolicyVi info={info} branches={branches} />
  ) : (
    <PolicyEn info={info} branches={branches} />
  );
}
