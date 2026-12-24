// Text shown on the landing page. General health advice only, never a diagnosis.

export const HEALTH_TIPS = [
  { icon: '💧', title: 'পর্যাপ্ত পানি পান করুন', text: 'প্রতিদিন ৮–১০ গ্লাস পানি পান করুন। গরমের দিনে ও ঘাম হলে আরও বেশি পানি দরকার।' },
  { icon: '🧼', title: 'সাবান দিয়ে হাত ধুন', text: 'খাওয়ার আগে ও টয়লেট ব্যবহারের পরে সাবান দিয়ে অন্তত ২০ সেকেন্ড ধরে হাত ধুয়ে নিন।' },
  { icon: '🦟', title: 'ডেঙ্গু থেকে সাবধান', text: 'বাড়ির আশেপাশে জমে থাকা পানি ফেলে দিন, দিনের বেলাতেও মশারি ব্যবহার করুন। জ্বর হলে দেরি না করে চিকিৎসকের পরামর্শ নিন।' },
  { icon: '💊', title: 'নিজে নিজে অ্যান্টিবায়োটিক নয়', text: 'চিকিৎসকের প্রেসক্রিপশন ছাড়া অ্যান্টিবায়োটিক খাবেন না, আর শুরু করলে পুরো কোর্স শেষ করুন।' },
  { icon: '❤️', title: 'রক্তচাপ ও ডায়াবেটিস পরীক্ষা', text: '৩০ বছর বয়সের পর নিয়মিত রক্তচাপ ও রক্তের সুগার পরীক্ষা করান। অনেক সময় এগুলোর কোনো লক্ষণ থাকে না।' },
  { icon: '🚶', title: 'প্রতিদিন হাঁটুন', text: 'দিনে অন্তত ৩০ মিনিট হাঁটুন। খাবারে লবণ, চিনি ও তেল কম খান, বেশি করে শাকসবজি ও ফল খান।' },
  { icon: '🥤', title: 'ডায়রিয়া হলে খাবার স্যালাইন', text: 'প্রতিবার পাতলা পায়খানার পর খাবার স্যালাইন খান। দুর্বলতা বাড়লে বা প্রস্রাব কমে গেলে দ্রুত হাসপাতালে যান।' },
  { icon: '😴', title: 'পর্যাপ্ত ঘুম', text: 'প্রতিদিন ৭–৮ ঘণ্টা ঘুমান। ঘুমানোর আগে মোবাইল স্ক্রিন কম দেখুন।' },
]

// The four service tiles under the hero.
export const SERVICES = [
  { icon: '🎫', title: 'সিরিয়াল বুকিং', text: 'পছন্দের ডাক্তারের সিরিয়াল নিন মাত্র এক মিনিটে।', cta: 'Book serial', to: '/doctors', tint: '#e0f2f1' },
  { icon: '⏱️', title: 'লাইভ সিরিয়াল', text: 'এখন কত নম্বর চলছে আর আপনার কত দেরি, লাইভ দেখুন।', cta: 'Live queue', to: '/my', tint: '#e0f2fe' },
  { icon: '🏥', title: 'হাসপাতাল খুঁজুন', text: 'কাছের হাসপাতাল, ক্লিনিক ও ডায়াগনস্টিক সেন্টার।', cta: 'Hospitals', to: '/hospitals', tint: '#fef3c7' },
  { icon: '👨‍⚕️', title: 'বিশেষজ্ঞ ডাক্তার', text: 'ডিগ্রি, চেম্বার, ফি আর বসার দিন এক জায়গায়।', cta: 'Doctors', to: '/doctors', tint: '#fce7f3' },
]

export const STEPS = [
  { n: '১', title: 'ডাক্তার খুঁজুন', en: 'Find a doctor', text: 'বিশেষজ্ঞতা, নাম বা এলাকা দিয়ে খুঁজুন।' },
  { n: '২', title: 'সিরিয়াল নিন', en: 'Book a serial', text: 'তারিখ বেছে নিন, সিরিয়াল নম্বর সাথে সাথে পেয়ে যাবেন।' },
  { n: '৩', title: 'লাইভ লাইন দেখুন', en: 'Watch the live queue', text: 'এখন কত নম্বর চলছে আর আপনার কত দেরি, ঘরে বসেই দেখুন।' },
  { n: '৪', title: 'সময়মতো আসুন', en: 'Arrive on time', text: 'আপনার পালা কাছে এলে চেম্বারে আসুন, লম্বা অপেক্ষা নেই।' },
]

// Specialty names in the database (English) with a Bangla label.
export const SPECIALTIES = [
  { value: 'Medicine', bn: 'মেডিসিন', icon: '🩺' },
  { value: 'Gynaecology', bn: 'গাইনি', icon: '🤰' },
  { value: 'Child Specialist', bn: 'শিশু', icon: '👶' },
  { value: 'Cardiology', bn: 'হৃদরোগ', icon: '❤️' },
  { value: 'Dermatology', bn: 'চর্মরোগ', icon: '🧴' },
  { value: 'ENT', bn: 'নাক-কান-গলা', icon: '👂' },
  { value: 'Orthopaedics', bn: 'হাড়-জোড়া', icon: '🦴' },
  { value: 'Diabetes & Hormone', bn: 'ডায়াবেটিস', icon: '🩸' },
]

export const HOSPITAL_TYPES = {
  hospital: { en: 'Hospital', bn: 'হাসপাতাল', icon: '🏥' },
  clinic: { en: 'Clinic', bn: 'ক্লিনিক', icon: '🏨' },
  diagnostic: { en: 'Diagnostic', bn: 'ডায়াগনস্টিক', icon: '🔬' },
  doctors: { en: 'Doctors\' chamber', bn: 'চেম্বার', icon: '👨‍⚕️' },
}

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
