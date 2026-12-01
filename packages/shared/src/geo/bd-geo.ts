export interface BdDistrictEntry {
  name: string;
  upazilas: ReadonlyArray<string>;
}

/**
 * Complete Bangladesh 64 Districts & Upazilas dataset (shared between API, Web ERP & Storefronts).
 */
export const BD_DISTRICTS: ReadonlyArray<BdDistrictEntry> = [
  { name: 'Bagerhat', upazilas: ['Bagerhat Sadar', 'Chitalmari', 'Fakirhat', 'Kachua', 'Mollahat', 'Mongla', 'Morrelganj', 'Rampal', 'Sarankhola'] },
  { name: 'Bandarban', upazilas: ['Ali Kadam', 'Bandarban Sadar', 'Lama', 'Naikhongchhari', 'Rowangchhari', 'Ruma', 'Thanchi'] },
  { name: 'Barguna', upazilas: ['Amtali', 'Bamna', 'Barguna Sadar', 'Betagi', 'Patharghata', 'Taltali'] },
  { name: 'Barishal', upazilas: ['Agailjhara', 'Babuganj', 'Bakerganj', 'Banaripara', 'Barisal Sadar', 'Gaurnadi', 'Hizla', 'Mehendiganj', 'Muladi', 'Wazirpur'] },
  { name: 'Bhola', upazilas: ['Bhola Sadar', 'Burhanuddin', 'Char Fasson', 'Daulatkhan', 'Lalmohan', 'Manpura', 'Tazumuddin'] },
  { name: 'Bogura', upazilas: ['Adamdighi', 'Bogura Sadar', 'Dhunat', 'Dhupchanchia', 'Gabtali', 'Kahaloo', 'Nandigram', 'Sariakandi', 'Shajahanpur', 'Sherpur', 'Shibganj', 'Sonatola'] },
  { name: 'Brahmanbaria', upazilas: ['Akhaura', 'Ashuganj', 'Bancharampur', 'Brahmanbaria Sadar', 'Bijoynagar', 'Kasba', 'Nabinagar', 'Nasirnagar', 'Sarail'] },
  { name: 'Chandpur', upazilas: ['Chandpur Sadar', 'Faridganj', 'Haimchar', 'Haziganj', 'Kachua', 'Matlab Dakshin', 'Matlab Uttar', 'Shahrasti'] },
  { name: 'Chapai Nawabganj', upazilas: ['Bholahat', 'Gomastapur', 'Nachole', 'Chapai Nawabganj Sadar', 'Shibganj'] },
  { name: 'Chattogram', upazilas: ['Anwara', 'Banshkhali', 'Boalkhali', 'Chandanaish', 'Fatikchhari', 'Hathazari', 'Karnaphuli', 'Lohagara', 'Mirsharai', 'Patiya', 'Rangunia', 'Raozan', 'Sandwip', 'Satkania', 'Sitakunda'] },
  { name: 'Chuadanga', upazilas: ['Alamdanga', 'Chuadanga Sadar', 'Damurhuda', 'Jibannagar'] },
  { name: "Cox's Bazar", upazilas: ['Chakaria', "Cox's Bazar Sadar", 'Kutubdia', 'Maheshkhali', 'Ramu', 'Teknaf', 'Ukhia', 'Pekua'] },
  { name: 'Cumilla', upazilas: ['Barura', 'Brahmanpara', 'Burichang', 'Chandina', 'Chauddagram', 'Cumilla Adarsha Sadar', 'Cumilla Sadar Dakshin', 'Daudkandi', 'Debidwar', 'Homna', 'Laksam', 'Lalmai', 'Meghna', 'Monohargonj', 'Muradnagar', 'Nangalkot', 'Titas'] },
  { name: 'Dhaka', upazilas: ['Dhaka Metro', 'Dhamrai', 'Dohar', 'Keraniganj', 'Nawabganj', 'Savar'] },
  { name: 'Dinajpur', upazilas: ['Birampur', 'Birganj', 'Biral', 'Bochaganj', 'Chirirbandar', 'Dinajpur Sadar', 'Ghoraghat', 'Hakimpur', 'Kaharole', 'Khansama', 'Nawabganj', 'Parbatipur', 'Phulbari'] },
  { name: 'Faridpur', upazilas: ['Alfadanga', 'Bhanga', 'Boalmari', 'Charbhadrasan', 'Faridpur Sadar', 'Madhukhali', 'Nagarkanda', 'Sadarpur', 'Saltha'] },
  { name: 'Feni', upazilas: ['Chhagalnaiya', 'Daganbhuiyan', 'Feni Sadar', 'Fulgazi', 'Parshuram', 'Sonagazi'] },
  { name: 'Gaibandha', upazilas: ['Phulchhari', 'Gaibandha Sadar', 'Gobindaganj', 'Palashbari', 'Sadullapur', 'Sughatta', 'Sundarganj'] },
  { name: 'Gazipur', upazilas: ['Gazipur Sadar', 'Kaliakair', 'Kaliganj', 'Kapasia', 'Sreepur'] },
  { name: 'Gopalganj', upazilas: ['Gopalganj Sadar', 'Kashiani', 'Kotalipara', 'Muksudpur', 'Tungipara'] },
  { name: 'Habiganj', upazilas: ['Ajmiriganj', 'Bahubal', 'Baniyachong', 'Chunarughat', 'Habiganj Sadar', 'Lakhai', 'Madhabpur', 'Nabiganj', 'Sayestaganj'] },
  { name: 'Jamalpur', upazilas: ['Baksiganj', 'Dewanganj', 'Islampur', 'Jamalpur Sadar', 'Madarganj', 'Melandaha', 'Sarishabari'] },
  { name: 'Jashore', upazilas: ['Abhaynagar', 'Bagherpara', 'Chaugachha', 'Jhikargachha', 'Keshabpur', 'Jashore Sadar', 'Manirampur', 'Sharsha'] },
  { name: 'Jhalokati', upazilas: ['Kathalia', 'Nalchhiti', 'Jhalokati Sadar', 'Rajapur'] },
  { name: 'Jhenaidah', upazilas: ['Harinakunda', 'Jhenaidah Sadar', 'Kaliganj', 'Kotchandpur', 'Maheshpur', 'Shailkupa'] },
  { name: 'Joypurhat', upazilas: ['Akkelpur', 'Joypurhat Sadar', 'Kalai', 'Khetlal', 'Panchbibi'] },
  { name: 'Khagrachari', upazilas: ['Dighinala', 'Khagrachhari Sadar', 'Lakshmichhari', 'Mahalchhari', 'Manikchhari', 'Matiranga', 'Panchhari', 'Ramgarh'] },
  { name: 'Khulna', upazilas: ['Batiaghata', 'Dacope', 'Dumuria', 'Dighalia', 'Koyra', 'Paikgachha', 'Phultala', 'Rupsha', 'Terokhada'] },
  { name: 'Kishoreganj', upazilas: ['Austagram', 'Bajitpur', 'Bhairab', 'Hossainpur', 'Itna', 'Karimganj', 'Katiadi', 'Kishoreganj Sadar', 'Kuliarchar', 'Mithamain', 'Nikli', 'Pakundia', 'Tarail'] },
  { name: 'Kurigram', upazilas: ['Bhurungamari', 'Char Rajibpur', 'Chilmari', 'Kurigram Sadar', 'Nageshwari', 'Phulbari', 'Rajarhat', 'Raomari', 'Ulipur'] },
  { name: 'Kushtia', upazilas: ['Bheramara', 'Daulatpur', 'Khoksa', 'Kumarkhali', 'Kushtia Sadar', 'Mirpur'] },
  { name: 'Lakshmipur', upazilas: ['Lakshmipur Sadar', 'Kamalnagar', 'Raipur', 'Ramganj', 'Ramgati'] },
  { name: 'Lalmonirhat', upazilas: ['Aditmari', 'Hatibandha', 'Kaliganj', 'Lalmonirhat Sadar', 'Patgram'] },
  { name: 'Madaripur', upazilas: ['Rajoir', 'Madaripur Sadar', 'Kalkini', 'Shibchar'] },
  { name: 'Magura', upazilas: ['Magura Sadar', 'Mohammadpur', 'Shalikha', 'Sreepur'] },
  { name: 'Manikganj', upazilas: ['Daulatpur', 'Ghior', 'Harirampur', 'Manikgonj Sadar', 'Saturia', 'Shivalaya', 'Singair'] },
  { name: 'Meherpur', upazilas: ['Gangni', 'Meherpur Sadar', 'Mujibnagar'] },
  { name: 'Moulvibazar', upazilas: ['Barlekha', 'Juri', 'Kamalganj', 'Kulaura', 'Moulvibazar Sadar', 'Rajnagar', 'Sreemangal'] },
  { name: 'Munshiganj', upazilas: ['Gazaria', 'Lohajang', 'Munshiganj Sadar', 'Sirajdikhan', 'Sreenagar', 'Tongibari'] },
  { name: 'Mymensingh', upazilas: ['Bhaluka', 'Dhobaura', 'Fulbaria', 'Gafargaon', 'Gauripur', 'Haluaghat', 'Ishwarganj', 'Mymensingh Sadar', 'Muktagachha', 'Nandail', 'Phulpur', 'Tara Khanda', 'Trishal'] },
  { name: 'Naogaon', upazilas: ['Atrai', 'Badalgachhi', 'Manda', 'Dhamoirhat', 'Mohadevpur', 'Naogaon Sadar', 'Niamatpur', 'Patnitala', 'Porsha', 'Raninagar', 'Sapahar'] },
  { name: 'Narail', upazilas: ['Kalia', 'Lohagara', 'Narail Sadar'] },
  { name: 'Narayanganj', upazilas: ['Araihazar', 'Bandar', 'Narayanganj Sadar', 'Rupganj', 'Sonargaon'] },
  { name: 'Narsingdi', upazilas: ['Belabo', 'Monohardi', 'Narsingdi Sadar', 'Palash', 'Raipura', 'Shibpur'] },
  { name: 'Natore', upazilas: ['Bagatipara', 'Baraigram', 'Gurudaspur', 'Lalpur', 'Natore Sadar', 'Singra', 'Naldanga'] },
  { name: 'Netrokona', upazilas: ['Atpara', 'Barhatta', 'Durgapur', 'Khaliajuri', 'Kalmakanda', 'Kendua', 'Madan', 'Mohanganj', 'Netrokona Sadar', 'Purbadhala'] },
  { name: 'Nilphamari', upazilas: ['Dimla', 'Domar', 'Jaldhaka', 'Kishoreganj', 'Nilphamari Sadar', 'Saidpur'] },
  { name: 'Noakhali', upazilas: ['Begumganj', 'Noakhali Sadar', 'Chatkhil', 'Companiganj', 'Hatiya', 'Kabirhat', 'Senbagh', 'Sonaimuri', 'Subarnachar'] },
  { name: 'Pabna', upazilas: ['Atgharia', 'Bera', 'Bhangura', 'Chatmohar', 'Faridpur', 'Ishwardi', 'Pabna Sadar', 'Santhia', 'Sujanagar'] },
  { name: 'Panchagarh', upazilas: ['Atwari', 'Boda', 'Debiganj', 'Panchagarh Sadar', 'Tetulia'] },
  { name: 'Patuakhali', upazilas: ['Bauphal', 'Dashmina', 'Dumki', 'Galachipa', 'Kalapara', 'Mirzaganj', 'Patuakhali Sadar', 'Rangabali'] },
  { name: 'Pirojpur', upazilas: ['Bhandaria', 'Indurkani', 'Kawkhali', 'Mathbaria', 'Nazirpur', 'Nesarabad (Swarupkati)', 'Pirojpur Sadar'] },
  { name: 'Rajbari', upazilas: ['Baliakandi', 'Goalandaghat', 'Kalukhali', 'Pangsha', 'Rajbari Sadar'] },
  { name: 'Rajshahi', upazilas: ['Bagha', 'Bagmara', 'Charghat', 'Durgapur', 'Godagari', 'Mohanpur', 'Paba', 'Puthia', 'Tanore'] },
  { name: 'Rangamati', upazilas: ['Bagaichhari', 'Barkal', 'Belaichhari', 'Juraichhari', 'Kaptai', 'Kawkhali', 'Langadu', 'Naniyachar', 'Rajasthali', 'Rangamati Sadar'] },
  { name: 'Rangpur', upazilas: ['Badarganj', 'Gangachhara', 'Kaunia', 'Mithapukur', 'Pirgachha', 'Pirganj', 'Rangpur Sadar', 'Taraganj'] },
  { name: 'Satkhira', upazilas: ['Assasuni', 'Debhata', 'Kalaroa', 'Kaliganj', 'Satkhira Sadar', 'Shyamnagar', 'Tala'] },
  { name: 'Shariatpur', upazilas: ['Bhedarganj', 'Damudya', 'Gosairhat', 'Naria', 'Shariatpur Sadar', 'Zajira'] },
  { name: 'Sherpur', upazilas: ['Jhenaigati', 'Nakla', 'Nalitabari', 'Sherpur Sadar', 'Sreebardi'] },
  { name: 'Sirajganj', upazilas: ['Belkuchi', 'Chauhali', 'Kamarkhanda', 'Kazipur', 'Raiganj', 'Shahjadpur', 'Sirajganj Sadar', 'Tarash', 'Ullahpara'] },
  { name: 'Sunamganj', upazilas: ['Bishwamvarpur', 'Chhatak', 'Dakshin Sunamganj', 'Derai', 'Dharamapasha', 'Dowarabazar', 'Jagannathpur', 'Jamalganj', 'Sullah', 'Sunamganj Sadar', 'Tahirpur'] },
  { name: 'Sylhet', upazilas: ['Balaganj', 'Beanibazar', 'Bishwanath', 'Companigonj', 'Dakshin Surma', 'Fenchuganj', 'Golapganj', 'Gowainghat', 'Jaintiapur', 'Kanaighat', 'Osmani Nagar', 'Sylhet Sadar', 'Zakiganj'] },
  { name: 'Tangail', upazilas: ['Basail', 'Bhuapur', 'Delduar', 'Dhanbari', 'Ghatail', 'Gopalpur', 'Kalihati', 'Madhupur', 'Mirzapur', 'Nagarpur', 'Sakhipur', 'Tangail Sadar'] },
  { name: 'Thakurgaon', upazilas: ['Baliadangi', 'Haripur', 'Pirganj', 'Ranisankail', 'Thakurgaon Sadar'] },
];

export type ShippingZone = 'INSIDE_DHAKA' | 'SUB_DHAKA' | 'OUTSIDE_DHAKA';

export interface ProductDeliveryRates {
  isCustom?: boolean;
  insideDhaka?: number;
  subDhaka?: number;
  outsideDhaka?: number;
}

export interface BusinessShippingDefaults {
  defaultInsideDhakaBdt: number;
  defaultSubDhakaBdt: number;
  defaultOutsideDhakaBdt: number;
  freeShippingMinOrderBdt?: number;
}

export function getUpazilasForDistrict(districtName?: string | null): string[] {
  if (!districtName) return [];
  const norm = districtName.trim().toLowerCase();
  const match = BD_DISTRICTS.find((d) => d.name.toLowerCase() === norm);
  return match ? [...match.upazilas] : [];
}

/**
 * Resolves a BD district (and optional upazila) into a standard 3-zone shipping tier.
 */
export function resolveShippingZone(
  district?: string | null,
  upazila?: string | null,
): ShippingZone {
  const normDist = (district || '').trim().toLowerCase();
  const normUpa = (upazila || '').trim().toLowerCase();

  // Sub-Dhaka outskirts (Gazipur, Narayanganj, or Dhaka outskirts like Savar/Keraniganj/Dhamrai/Dohar/Nawabganj)
  if (
    normDist === 'gazipur' ||
    normDist === 'narayanganj' ||
    normDist === 'গাজীপুর' ||
    normDist === 'নারায়ণগঞ্জ' ||
    normDist === 'dis-03' ||
    normDist === 'dis-09' ||
    normUpa === 'savar' ||
    normUpa === 'keraniganj' ||
    normUpa === 'dhamrai' ||
    normUpa === 'dohar'
  ) {
    return 'SUB_DHAKA';
  }

  if (
    normDist === 'dhaka' ||
    normDist.includes('dhaka') ||
    normDist === 'ঢাকা' ||
    normDist === 'dis-01'
  ) {
    return 'INSIDE_DHAKA';
  }

  return 'OUTSIDE_DHAKA';
}

/**
 * Computes authoritative order delivery charge in BDT using business defaults,
 * product-specific custom 3-zone overrides (taking the highest item rate), and free-shipping threshold.
 */
export function calculateShippingChargeBdt(params: {
  district?: string | null;
  upazila?: string | null;
  subtotalBdt: number;
  items?: Array<{ deliveryRates?: ProductDeliveryRates | null }>;
  businessDefaults?: Partial<BusinessShippingDefaults>;
}): { zone: ShippingZone; chargeBdt: number; freeShippingApplied: boolean } {
  const zone = resolveShippingZone(params.district, params.upazila);
  const freeMin = Number(params.businessDefaults?.freeShippingMinOrderBdt ?? 0);
  if (freeMin > 0 && params.subtotalBdt >= freeMin) {
    return { zone, chargeBdt: 0, freeShippingApplied: true };
  }

  const defaultRate =
    zone === 'INSIDE_DHAKA'
      ? Number(params.businessDefaults?.defaultInsideDhakaBdt ?? 80)
      : zone === 'SUB_DHAKA'
        ? Number(params.businessDefaults?.defaultSubDhakaBdt ?? 100)
        : Number(params.businessDefaults?.defaultOutsideDhakaBdt ?? 130);

  const items = params.items || [];
  if (items.length === 0) {
    return { zone, chargeBdt: defaultRate, freeShippingApplied: false };
  }

  const itemRates = items.map((item) => {
    const dr = item?.deliveryRates;
    if (dr?.isCustom) {
      if (zone === 'INSIDE_DHAKA' && typeof dr.insideDhaka === 'number' && dr.insideDhaka >= 0) {
        return dr.insideDhaka;
      }
      if (zone === 'SUB_DHAKA' && typeof dr.subDhaka === 'number' && dr.subDhaka >= 0) {
        return dr.subDhaka;
      }
      if (zone === 'OUTSIDE_DHAKA' && typeof dr.outsideDhaka === 'number' && dr.outsideDhaka >= 0) {
        return dr.outsideDhaka;
      }
    }
    return defaultRate;
  });

  return {
    zone,
    chargeBdt: Math.max(...itemRates),
    freeShippingApplied: false,
  };
}

/**
 * Calculates total parcel weight in grams for courier booking (Pathao/RedX/Steadfast).
 */
export function calculateParcelWeightGrams(
  items: Array<{ weightGrams?: number | null; quantity: number }>,
  fallbackUnitGrams = 500,
): number {
  if (!items || items.length === 0) return fallbackUnitGrams;
  let total = 0;
  for (const item of items) {
    const qty = Math.max(1, Number(item.quantity || 1));
    const unitWeight =
      item.weightGrams && item.weightGrams > 0 ? item.weightGrams : fallbackUnitGrams;
    total += unitWeight * qty;
  }
  return Math.max(100, total);
}
