/**
 * Country calling codes, national number masks and digit limits.
 * Generated from Google libphonenumber metadata (territory codes, mobile
 * possible lengths and example formats). Masks use X for a digit and - for
 * visual separators; e.g. Egypt (+20) is XXX-XXX-XXXX (10 digits).
 */

export interface PhoneCountry {
  iso2: string
  name: string
  dial: string
  mask: string
  min: number
  max: number
  primary?: boolean
}

export const PHONE_COUNTRIES: PhoneCountry[] = [
  { iso2: 'AF', name: "Afghanistan", dial: '93', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'AL', name: "Albania", dial: '355', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'DZ', name: "Algeria", dial: '213', mask: 'XXX-XX-XX-XX', min: 9, max: 9 },
  { iso2: 'AS', name: "American Samoa", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'AD', name: "Andorra", dial: '376', mask: 'XXX-XXXXXX', min: 6, max: 9 },
  { iso2: 'AO', name: "Angola", dial: '244', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'AI', name: "Anguilla", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'AG', name: "Antigua and Barbuda", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'AR', name: "Argentina", dial: '54', mask: 'XXX-XXX-XXXXX', min: 10, max: 11 },
  { iso2: 'AM', name: "Armenia", dial: '374', mask: 'XX-XXXXXX', min: 8, max: 8 },
  { iso2: 'AW', name: "Aruba", dial: '297', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'AU', name: "Australia", dial: '61', mask: 'XXX-XXX-XXX', min: 9, max: 9, primary: true },
  { iso2: 'AT', name: "Austria", dial: '43', mask: 'XXX-XXXXXXXXXX', min: 9, max: 13 },
  { iso2: 'AZ', name: "Azerbaijan", dial: '994', mask: 'XX-XXX-XX-XX', min: 9, max: 9 },
  { iso2: 'BS', name: "Bahamas", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'BH', name: "Bahrain", dial: '973', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'BD', name: "Bangladesh", dial: '880', mask: 'XXXX-XXXXXX', min: 10, max: 10 },
  { iso2: 'BB', name: "Barbados", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'BY', name: "Belarus", dial: '375', mask: 'XX-XXX-XX-XX', min: 9, max: 9 },
  { iso2: 'BE', name: "Belgium", dial: '32', mask: 'XXX-XX-XX-XX', min: 9, max: 9 },
  { iso2: 'BZ', name: "Belize", dial: '501', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'BJ', name: "Benin", dial: '229', mask: 'XX-XX-XX-XX-XX', min: 10, max: 10 },
  { iso2: 'BM', name: "Bermuda", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'BT', name: "Bhutan", dial: '975', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'BO', name: "Bolivia", dial: '591', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'BA', name: "Bosnia and Herzegovina", dial: '387', mask: 'XX-XXX-XXXX', min: 8, max: 9 },
  { iso2: 'BW', name: "Botswana", dial: '267', mask: 'XX-XXX-XXX', min: 8, max: 8 },
  { iso2: 'BR', name: "Brazil", dial: '55', mask: 'XX-XXXXX-XXXX', min: 10, max: 11 },
  { iso2: 'IO', name: "British Indian Ocean Territory", dial: '246', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'VG', name: "British Virgin Islands", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'BN', name: "Brunei", dial: '673', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'BG', name: "Bulgaria", dial: '359', mask: 'XX-XXX-XXXX', min: 8, max: 9 },
  { iso2: 'BF', name: "Burkina Faso", dial: '226', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'BI', name: "Burundi", dial: '257', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'KH', name: "Cambodia", dial: '855', mask: 'XX-XXX-XXXX', min: 8, max: 9 },
  { iso2: 'CM', name: "Cameroon", dial: '237', mask: 'X-XX-XX-XX-XX', min: 9, max: 9 },
  { iso2: 'CA', name: "Canada", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'CV', name: "Cape Verde", dial: '238', mask: 'XXX-XX-XX', min: 7, max: 7 },
  { iso2: 'BQ', name: "Caribbean Netherlands", dial: '599', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'KY', name: "Cayman Islands", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'CF', name: "Central African Republic", dial: '236', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'TD', name: "Chad", dial: '235', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'CL', name: "Chile", dial: '56', mask: 'X-XXXX-XXXX', min: 9, max: 9 },
  { iso2: 'CN', name: "China", dial: '86', mask: 'XXX-XXXX-XXXX', min: 11, max: 11 },
  { iso2: 'CX', name: "Christmas Island", dial: '61', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'CC', name: "Cocos (Keeling) Islands", dial: '61', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'CO', name: "Colombia", dial: '57', mask: 'XXX-XXXXXXX', min: 10, max: 10 },
  { iso2: 'KM', name: "Comoros", dial: '269', mask: 'XXX-XX-XX', min: 7, max: 7 },
  { iso2: 'CG', name: "Congo", dial: '242', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'CK', name: "Cook Islands", dial: '682', mask: 'XX-XXX', min: 5, max: 5 },
  { iso2: 'CR', name: "Costa Rica", dial: '506', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'HR', name: "Croatia", dial: '385', mask: 'XX-XXX-XXXX', min: 8, max: 9 },
  { iso2: 'CU', name: "Cuba", dial: '53', mask: 'X-XXXXXXX', min: 8, max: 8 },
  { iso2: 'CW', name: "Curaçao", dial: '599', mask: 'X-XXX-XXXX', min: 7, max: 8, primary: true },
  { iso2: 'CY', name: "Cyprus", dial: '357', mask: 'XX-XXXXXX', min: 8, max: 8 },
  { iso2: 'CZ', name: "Czechia", dial: '420', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'CD', name: "DR Congo", dial: '243', mask: 'XXX-XXX-XXX', min: 7, max: 9 },
  { iso2: 'DK', name: "Denmark", dial: '45', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'DJ', name: "Djibouti", dial: '253', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'DM', name: "Dominica", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'DO', name: "Dominican Republic", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'EC', name: "Ecuador", dial: '593', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'EG', name: "Egypt", dial: '20', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'SV', name: "El Salvador", dial: '503', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'GQ', name: "Equatorial Guinea", dial: '240', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'ER', name: "Eritrea", dial: '291', mask: 'X-XXX-XXX', min: 7, max: 7 },
  { iso2: 'EE', name: "Estonia", dial: '372', mask: 'XXXX-XXXX', min: 7, max: 8 },
  { iso2: 'SZ', name: "Eswatini", dial: '268', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'ET', name: "Ethiopia", dial: '251', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'FK', name: "Falkland Islands", dial: '500', mask: 'XXXXX', min: 5, max: 5 },
  { iso2: 'FO', name: "Faroe Islands", dial: '298', mask: 'XX-XX-XX', min: 6, max: 6 },
  { iso2: 'FJ', name: "Fiji", dial: '679', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'FI', name: "Finland", dial: '358', mask: 'XX-XXXXXXXX', min: 9, max: 10, primary: true },
  { iso2: 'FR', name: "France", dial: '33', mask: 'X-XX-XX-XX-XX', min: 9, max: 9 },
  { iso2: 'GF', name: "French Guiana", dial: '594', mask: 'XXX-XX-XX-XX', min: 9, max: 9 },
  { iso2: 'PF', name: "French Polynesia", dial: '689', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'GA', name: "Gabon", dial: '241', mask: 'XX-XX-XX-XX', min: 7, max: 8 },
  { iso2: 'GM', name: "Gambia", dial: '220', mask: 'XXX-XXXXXX', min: 7, max: 9 },
  { iso2: 'GE', name: "Georgia", dial: '995', mask: 'XXX-XX-XX-XX', min: 9, max: 9 },
  { iso2: 'DE', name: "Germany", dial: '49', mask: 'XXXX-XXXXXXX', min: 10, max: 11 },
  { iso2: 'GH', name: "Ghana", dial: '233', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'GI', name: "Gibraltar", dial: '350', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'GR', name: "Greece", dial: '30', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'GL', name: "Greenland", dial: '299', mask: 'XX-XX-XX', min: 6, max: 6 },
  { iso2: 'GD', name: "Grenada", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'GP', name: "Guadeloupe", dial: '590', mask: 'XXX-XX-XX-XX', min: 9, max: 9, primary: true },
  { iso2: 'GU', name: "Guam", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'GT', name: "Guatemala", dial: '502', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'GG', name: "Guernsey", dial: '44', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'GN', name: "Guinea", dial: '224', mask: 'XXX-XX-XX-XX', min: 9, max: 9 },
  { iso2: 'GW', name: "Guinea-Bissau", dial: '245', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'GY', name: "Guyana", dial: '592', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'HT', name: "Haiti", dial: '509', mask: 'XX-XX-XXXX', min: 8, max: 8 },
  { iso2: 'HN', name: "Honduras", dial: '504', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'HK', name: "Hong Kong", dial: '852', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'HU', name: "Hungary", dial: '36', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'IS', name: "Iceland", dial: '354', mask: 'XXX-XXXXXX', min: 7, max: 9 },
  { iso2: 'IN', name: "India", dial: '91', mask: 'XXXXX-XXXXX', min: 10, max: 10 },
  { iso2: 'ID', name: "Indonesia", dial: '62', mask: 'XXX-XXX-XXXXXX', min: 9, max: 12 },
  { iso2: 'IR', name: "Iran", dial: '98', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'IQ', name: "Iraq", dial: '964', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'IE', name: "Ireland", dial: '353', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'IM', name: "Isle of Man", dial: '44', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'IL', name: "Israel", dial: '972', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'IT', name: "Italy", dial: '39', mask: 'XXX-XXX-XXXX', min: 9, max: 10, primary: true },
  { iso2: 'CI', name: "Ivory Coast", dial: '225', mask: 'XX-XX-XX-XXXX', min: 10, max: 10 },
  { iso2: 'JM', name: "Jamaica", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'JP', name: "Japan", dial: '81', mask: 'XX-XXXX-XXXX', min: 10, max: 10 },
  { iso2: 'JE', name: "Jersey", dial: '44', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'JO', name: "Jordan", dial: '962', mask: 'X-XXXX-XXXX', min: 9, max: 9 },
  { iso2: 'KZ', name: "Kazakhstan", dial: '7', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'KE', name: "Kenya", dial: '254', mask: 'XXX-XXXXXX', min: 9, max: 9 },
  { iso2: 'KI', name: "Kiribati", dial: '686', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'XK', name: "Kosovo", dial: '383', mask: 'XX-XXX-XXX', min: 8, max: 8 },
  { iso2: 'KW', name: "Kuwait", dial: '965', mask: 'XXX-XXXXX', min: 8, max: 8 },
  { iso2: 'KG', name: "Kyrgyzstan", dial: '996', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'LA', name: "Laos", dial: '856', mask: 'XX-XX-XXX-XXX', min: 9, max: 10 },
  { iso2: 'LV', name: "Latvia", dial: '371', mask: 'XX-XXX-XXX', min: 8, max: 8 },
  { iso2: 'LB', name: "Lebanon", dial: '961', mask: 'XX-XXX-XXX', min: 7, max: 8 },
  { iso2: 'LS', name: "Lesotho", dial: '266', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'LR', name: "Liberia", dial: '231', mask: 'XX-XXX-XXXX', min: 7, max: 9 },
  { iso2: 'LY', name: "Libya", dial: '218', mask: 'XX-XXXXXXX', min: 9, max: 9 },
  { iso2: 'LI', name: "Liechtenstein", dial: '423', mask: 'XXX-XXX-XXX', min: 7, max: 9 },
  { iso2: 'LT', name: "Lithuania", dial: '370', mask: 'XXX-XXXXX', min: 8, max: 8 },
  { iso2: 'LU', name: "Luxembourg", dial: '352', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'MO', name: "Macau", dial: '853', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'MG', name: "Madagascar", dial: '261', mask: 'XX-XX-XXX-XX', min: 9, max: 9 },
  { iso2: 'MW', name: "Malawi", dial: '265', mask: 'XXX-XX-XX-XX', min: 9, max: 9 },
  { iso2: 'MY', name: "Malaysia", dial: '60', mask: 'XX-XXX-XXXXX', min: 9, max: 10 },
  { iso2: 'MV', name: "Maldives", dial: '960', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'ML', name: "Mali", dial: '223', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'MT', name: "Malta", dial: '356', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'MH', name: "Marshall Islands", dial: '692', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'MQ', name: "Martinique", dial: '596', mask: 'XXX-XX-XX-XX', min: 9, max: 9 },
  { iso2: 'MR', name: "Mauritania", dial: '222', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'MU', name: "Mauritius", dial: '230', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'YT', name: "Mayotte", dial: '262', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'MX', name: "Mexico", dial: '52', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'FM', name: "Micronesia", dial: '691', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'MD', name: "Moldova", dial: '373', mask: 'XXX-XX-XXX', min: 8, max: 8 },
  { iso2: 'MC', name: "Monaco", dial: '377', mask: 'X-XX-XX-XX-XX', min: 8, max: 9 },
  { iso2: 'MN', name: "Mongolia", dial: '976', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'ME', name: "Montenegro", dial: '382', mask: 'XX-XXX-XXX', min: 8, max: 8 },
  { iso2: 'MS', name: "Montserrat", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'MA', name: "Morocco", dial: '212', mask: 'X-XX-XX-XX-XX', min: 9, max: 9, primary: true },
  { iso2: 'MZ', name: "Mozambique", dial: '258', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'MM', name: "Myanmar", dial: '95', mask: 'X-XXX-XXXXXX', min: 8, max: 10 },
  { iso2: 'NA', name: "Namibia", dial: '264', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'NR', name: "Nauru", dial: '674', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'NP', name: "Nepal", dial: '977', mask: 'XXX-XXXXXXX', min: 10, max: 10 },
  { iso2: 'NL', name: "Netherlands", dial: '31', mask: 'X-XXXXXXXXXX', min: 9, max: 11 },
  { iso2: 'NC', name: "New Caledonia", dial: '687', mask: 'XX-XX-XX', min: 6, max: 6 },
  { iso2: 'NZ', name: "New Zealand", dial: '64', mask: 'XX-XXX-XXXXX', min: 8, max: 10 },
  { iso2: 'NI', name: "Nicaragua", dial: '505', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'NE', name: "Niger", dial: '227', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'NG', name: "Nigeria", dial: '234', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'NU', name: "Niue", dial: '683', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'NF', name: "Norfolk Island", dial: '672', mask: 'X-XXXXX', min: 6, max: 6 },
  { iso2: 'KP', name: "North Korea", dial: '850', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'MK', name: "North Macedonia", dial: '389', mask: 'XX-XXX-XXX', min: 8, max: 8 },
  { iso2: 'MP', name: "Northern Mariana Islands", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'NO', name: "Norway", dial: '47', mask: 'XX-XX-XX-XX', min: 8, max: 8, primary: true },
  { iso2: 'OM', name: "Oman", dial: '968', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'PK', name: "Pakistan", dial: '92', mask: 'XXX-XXXXXXX', min: 10, max: 10 },
  { iso2: 'PW', name: "Palau", dial: '680', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'PS', name: "Palestine", dial: '970', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'PA', name: "Panama", dial: '507', mask: 'XXXX-XXXX', min: 7, max: 8 },
  { iso2: 'PG', name: "Papua New Guinea", dial: '675', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'PY', name: "Paraguay", dial: '595', mask: 'XXX-XXXXXX', min: 9, max: 9 },
  { iso2: 'PE', name: "Peru", dial: '51', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'PH', name: "Philippines", dial: '63', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'PL', name: "Poland", dial: '48', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'PT', name: "Portugal", dial: '351', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'PR', name: "Puerto Rico", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'QA', name: "Qatar", dial: '974', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'RO', name: "Romania", dial: '40', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'RU', name: "Russia", dial: '7', mask: 'XXX-XXX-XX-XX', min: 10, max: 10, primary: true },
  { iso2: 'RW', name: "Rwanda", dial: '250', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'RE', name: "Réunion", dial: '262', mask: 'XXX-XX-XX-XX', min: 9, max: 9, primary: true },
  { iso2: 'BL', name: "Saint Barthélemy", dial: '590', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'SH', name: "Saint Helena, Ascension and Tristan da Cunha", dial: '290', mask: 'XXXXX', min: 5, max: 5, primary: true },
  { iso2: 'KN', name: "Saint Kitts and Nevis", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'LC', name: "Saint Lucia", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'MF', name: "Saint Martin", dial: '590', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'PM', name: "Saint Pierre and Miquelon", dial: '508', mask: 'XX-XX-XXXXX', min: 6, max: 9 },
  { iso2: 'VC', name: "Saint Vincent and the Grenadines", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'WS', name: "Samoa", dial: '685', mask: 'XX-XXXXXXXX', min: 7, max: 10 },
  { iso2: 'SM', name: "San Marino", dial: '378', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'SA', name: "Saudi Arabia", dial: '966', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'SN', name: "Senegal", dial: '221', mask: 'XX-XXX-XX-XX', min: 9, max: 9 },
  { iso2: 'RS', name: "Serbia", dial: '381', mask: 'XX-XXXXXXXX', min: 8, max: 10 },
  { iso2: 'SC', name: "Seychelles", dial: '248', mask: 'X-XXX-XXX', min: 7, max: 7 },
  { iso2: 'SL', name: "Sierra Leone", dial: '232', mask: 'XX-XXXXXX', min: 8, max: 8 },
  { iso2: 'SG', name: "Singapore", dial: '65', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'SX', name: "Sint Maarten", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'SK', name: "Slovakia", dial: '421', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'SI', name: "Slovenia", dial: '386', mask: 'XX-XXX-XXX', min: 8, max: 8 },
  { iso2: 'SB', name: "Solomon Islands", dial: '677', mask: 'XX-XXXXX', min: 5, max: 7 },
  { iso2: 'SO', name: "Somalia", dial: '252', mask: 'X-XXXXXXXX', min: 7, max: 9 },
  { iso2: 'ZA', name: "South Africa", dial: '27', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'KR', name: "South Korea", dial: '82', mask: 'XX-XXXX-XXXX', min: 9, max: 10 },
  { iso2: 'SS', name: "South Sudan", dial: '211', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'ES', name: "Spain", dial: '34', mask: 'XXX-XX-XX-XX', min: 9, max: 9 },
  { iso2: 'LK', name: "Sri Lanka", dial: '94', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'SD', name: "Sudan", dial: '249', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'SR', name: "Suriname", dial: '597', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'SJ', name: "Svalbard and Jan Mayen", dial: '47', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'SE', name: "Sweden", dial: '46', mask: 'XX-XXX-XX-XX', min: 9, max: 9 },
  { iso2: 'CH', name: "Switzerland", dial: '41', mask: 'XX-XXX-XX-XX', min: 9, max: 9 },
  { iso2: 'SY', name: "Syria", dial: '963', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'ST', name: "São Tomé and Príncipe", dial: '239', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'TW', name: "Taiwan", dial: '886', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'TJ', name: "Tajikistan", dial: '992', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'TZ', name: "Tanzania", dial: '255', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'TH', name: "Thailand", dial: '66', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'TL', name: "Timor-Leste", dial: '670', mask: 'XXXX-XXXX', min: 8, max: 8 },
  { iso2: 'TG', name: "Togo", dial: '228', mask: 'XX-XX-XX-XX', min: 8, max: 8 },
  { iso2: 'TK', name: "Tokelau", dial: '690', mask: 'XXX-XXXX', min: 4, max: 7 },
  { iso2: 'TO', name: "Tonga", dial: '676', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'TT', name: "Trinidad and Tobago", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'TN', name: "Tunisia", dial: '216', mask: 'XX-XXX-XXX', min: 8, max: 8 },
  { iso2: 'TM', name: "Turkmenistan", dial: '993', mask: 'XX-XXXXXX', min: 8, max: 8 },
  { iso2: 'TC', name: "Turks and Caicos Islands", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'TV', name: "Tuvalu", dial: '688', mask: 'XX-XXXXX', min: 6, max: 7 },
  { iso2: 'TR', name: "Türkiye", dial: '90', mask: 'XXX-XXX-XX-XX', min: 10, max: 10 },
  { iso2: 'UG', name: "Uganda", dial: '256', mask: 'XXX-XXXXXX', min: 9, max: 9 },
  { iso2: 'UA', name: "Ukraine", dial: '380', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'AE', name: "United Arab Emirates", dial: '971', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'GB', name: "United Kingdom", dial: '44', mask: 'XXXX-XXXXXX', min: 10, max: 10, primary: true },
  { iso2: 'US', name: "United States", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10, primary: true },
  { iso2: 'VI', name: "United States Virgin Islands", dial: '1', mask: 'XXX-XXX-XXXX', min: 10, max: 10 },
  { iso2: 'UY', name: "Uruguay", dial: '598', mask: 'XX-XXX-XXX', min: 8, max: 8 },
  { iso2: 'UZ', name: "Uzbekistan", dial: '998', mask: 'XX-XXX-XX-XX', min: 9, max: 9 },
  { iso2: 'VU', name: "Vanuatu", dial: '678', mask: 'XXX-XXXX', min: 7, max: 7 },
  { iso2: 'VA', name: "Vatican City", dial: '39', mask: 'XXX-XXX-XXXX', min: 9, max: 10 },
  { iso2: 'VE', name: "Venezuela", dial: '58', mask: 'XXX-XXXXXXX', min: 10, max: 10 },
  { iso2: 'VN', name: "Vietnam", dial: '84', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'WF', name: "Wallis and Futuna", dial: '681', mask: 'XX-XX-XX', min: 6, max: 6 },
  { iso2: 'EH', name: "Western Sahara", dial: '212', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'YE', name: "Yemen", dial: '967', mask: 'XXX-XXX-XXX', min: 9, max: 9 },
  { iso2: 'ZM', name: "Zambia", dial: '260', mask: 'XX-XXXXXXX', min: 9, max: 9 },
  { iso2: 'ZW', name: "Zimbabwe", dial: '263', mask: 'XX-XXX-XXXX', min: 9, max: 9 },
  { iso2: 'AX', name: "Åland Islands", dial: '358', mask: 'XXX-XXX-XXXX', min: 9, max: 10 },
]

export interface PhoneValidation {
  /** E.164 value when a complete number is entered, otherwise ''. */
  value: string
  /** True when the optional field is blank or holds a complete valid number. */
  complete: boolean
  error: string | null
  country: PhoneCountry | null
}

/** Max national digits when the typed calling code doesn't match a country. */
const UNKNOWN_COUNTRY_MAX = 12
const UNKNOWN_COUNTRY_MASK = 'XXX-XXX-XXXXXX'

export const PHONE_COUNTRY_BY_ISO: Record<string, PhoneCountry> = Object.fromEntries(
  PHONE_COUNTRIES.map((country) => [country.iso2, country]),
)

const COUNTRIES_BY_DIAL: Record<string, PhoneCountry[]> = {}
for (const country of PHONE_COUNTRIES) {
  ;(COUNTRIES_BY_DIAL[country.dial] ??= []).push(country)
}

const PRIMARY_COUNTRY_BY_DIAL: Record<string, PhoneCountry> = {}
for (const [dial, list] of Object.entries(COUNTRIES_BY_DIAL)) {
  PRIMARY_COUNTRY_BY_DIAL[dial] = list.find((country) => country.primary) ?? list[0]
}

export function getPhoneCountry(iso2: string | null | undefined): PhoneCountry | null {
  if (!iso2) return null
  return PHONE_COUNTRY_BY_ISO[iso2.toUpperCase()] ?? null
}

/** Resolve a calling code to a country, keeping the current one when it shares that code. */
export function pickCountryForDial(
  dial: string,
  currentIso?: string | null,
): PhoneCountry | null {
  const matches = COUNTRIES_BY_DIAL[dial]
  if (!matches || matches.length === 0) return null
  if (currentIso) {
    const current = matches.find((country) => country.iso2 === currentIso)
    if (current) return current
  }
  return PRIMARY_COUNTRY_BY_DIAL[dial] ?? matches[0]
}

export function maskForCountry(country: PhoneCountry | null): string {
  return country?.mask ?? UNKNOWN_COUNTRY_MASK
}

export function maxNationalDigits(country: PhoneCountry | null): number {
  return country?.max ?? UNKNOWN_COUNTRY_MAX
}

export function formatNationalNumber(digits: string, mask: string): string {
  const clean = digits.replace(/\D/g, '').slice(0, mask.replace(/[^X]/g, '').length)
  let out = ''
  let index = 0
  for (const char of mask) {
    if (index >= clean.length) break
    if (char === 'X') {
      out += clean[index]
      index += 1
    } else if (out) {
      out += char
    }
  }
  return out
}

/**
 * Validate the national part against the selected country's mask length limits.
 * The optional field is valid when blank; partial input is reported as incomplete.
 */
export function validatePhoneNumber(
  dial: string,
  nationalDigits: string,
  country: PhoneCountry | null,
): PhoneValidation {
  const dialDigits = dial.replace(/\D/g, '')
  const digits = nationalDigits.replace(/\D/g, '')

  if (!digits) {
    return { value: '', complete: true, error: null, country }
  }
  if (!dialDigits) {
    return { value: '', complete: false, error: 'Enter a country code.', country: null }
  }
  if (!country) {
    return {
      value: '',
      complete: false,
      error: 'Unknown country code. Choose a country from the list.',
      country: null,
    }
  }
  if (digits.length > country.max) {
    return {
      value: '',
      complete: false,
      error: `Enter a ${country.name} number with at most ${country.max} digits.`,
      country,
    }
  }
  if (digits.length < country.min) {
    const expected =
      country.min === country.max ? `${country.min}` : `${country.min}–${country.max}`
    return {
      value: '',
      complete: false,
      error: `Enter a complete ${country.name} phone number (${expected} digits).`,
      country,
    }
  }
  if (country.iso2 === 'EG' && !/^1[0125]\d{8}$/.test(digits)) {
    return {
      value: '',
      complete: false,
      error: 'Egyptian mobile numbers start with 10, 11, 12 or 15 (e.g. 101-234-5678).',
      country,
    }
  }
  const totalDigits = dialDigits.length + digits.length
  if (totalDigits < 8 || totalDigits > 15) {
    return {
      value: '',
      complete: false,
      error: 'Enter a valid phone number (8–15 digits including the country code).',
      country,
    }
  }
  return { value: `+${dialDigits}${digits}`, complete: true, error: null, country }
}
