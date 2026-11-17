// ─── naming.js ───────────────────────────────────────────────────────────────
// /naming
// AI 호출 없이 내장 데이터베이스로 즉시 동작하는 오프라인 랜덤 이름 생성기 & 영어 애칭 사전.
// - 한국어 이름: 요즘(성+이름) / 옛날(성+이름) / 시대물(이름만)
// - 영어 이름: 여자 / 남자 / Family Name / 애칭 (본명 ↔ 애칭 양방향 검색)

import { SlashCommandParser } from '/scripts/slash-commands/SlashCommandParser.js';
import { SlashCommand } from '/scripts/slash-commands/SlashCommand.js';
import { ARGUMENT_TYPE, SlashCommandArgument } from '/scripts/slash-commands/SlashCommandArgument.js';
import { createPanel, getPanelBody, closePanel } from './panel-ui.js';
import { copyText } from './state.js';

const PANEL_ID = 'ws-naming-panel';

// 한국어 단성 티어 가중치: 주요 성씨(42%) · 일반 성씨(33%) · 개성 성씨(18%) · 희귀 성씨(7%)
const KR_SURNAME_TIERS = [
    {
        weight: 42,
        items: [
            '김', '김', '이', '이', '박', '박', '최', '정', '강', '조',
            '윤', '장', '임', '한', '오', '서', '신',
        ],
    },
    {
        weight: 33,
        items: [
            '권', '황', '안', '송', '류', '전', '홍', '고', '문', '양',
            '손', '배', '백', '허', '유', '남', '심', '노', '하', '곽',
            '성', '차', '주', '우', '구', '민',
        ],
    },
    {
        weight: 18,
        items: [
            '진', '엄', '채', '원', '천', '방', '공', '현', '함', '변',
            '염', '여', '추', '도', '소', '석', '선', '설', '마', '길',
            '연', '위', '표', '명', '기', '반', '라', '왕', '금', '옥',
            '육', '인', '맹', '제',
        ],
    },
    {
        weight: 7,
        items: [
            '모', '탁', '국', '어', '은', '편', '용', '피', '감', '빈',
            '사', '부', '복', '목', '형', '두', '상', '음', '갈', '경',
            '봉', '나', '지', '단', '범',
        ],
    },
];

// 현대·옛날 4글자 조합용 한국 실존 복성
const KR_DOUBLE_SURNAMES = [
    '남궁', '남궁', '선우', '선우', '황보', '황보', '제갈', '사공', '서문', '독고', '동방', '어금',
];

// ── 요즘 여자 / 요즘 남자 ───────────────────────────────────────────────────
const KR_FEMALE_NAMES = [
    '서연', '하윤', '지우', '서윤', '민서', '수아', '윤서', '지유', '채원', '지아',
    '하은', '다은', '예은', '소율', '예진', '시은', '연우', '아린', '유나', '세아',
    '나연', '가은', '지안', '혜린', '은서', '희원', '도연', '수빈', '서영', '태희',
    '주아', '현서', '라희', '재인', '보민', '이서', '하린', '유진', '소현', '예림',
    '지민', '아영', '유리', '다인', '연서', '소윤', '혜원', '은채', '시연', '수현',
    '예나', '채린', '승아', '주연', '선우', '예원', '서아', '리원', '해인', '서현',
    '민지', '지원', '다혜', '지윤', '소연', '세연', '규리', '나현', '윤아', '희주',
    '혜진', '가영', '유림', '민채', '소은', '지혜', '여진', '채영', '지효', '서희',
    '수연', '다연', '유주', '하연', '희진', '재희', '혜수', '아현', '나은', '연희',
    '가희', '채은', '서진', '유정', '다영', '세희', '혜인', '수민', '나린', '다정',
    '윤진', '은우', '보영', '예서', '하영', '소미', '세은', '유빈', '연주',
    '효진', '현정', '은지', '정원', '서정', '지현', '수진', '민아', '시아', '아름',
    '태은', '채아', '하경', '다솜', '솔아', '혜성', '은비', '소정', '가람', '단아',
    '로아', '은유', '주원', '채윤', '수인', '세린', '현아', '민경', '보경',
    // 일상형·중간 지대 & 엄선 특수음절 이름 (이슬/한솔/소담 등은 조립 풀 대신 완제품으로만 등장)
    '현명', '태경', '규원', '도경', '지완', '수경', '유경', '선영', '승희', '정윤',
    '해원', '예지', '은주', '이슬', '한솔', '소담', '다온', '하온', '은솔', '민주',
    '소영', '주영', '은영', '서경', '재영', '인서', '영서', '진서', '윤지', '현지',
    '주희', '재경', '민영', '윤경', '서우', '현주', '승연', '지영', '선아', '태연',
    '혜정', '세영', '시원', '하늘', '보라', '다빛', '은결', '한결', '가온', '봄이',
];

const KR_MODERN_F_1 = [
    '봄', '별', '솔', '린', '율', '윤', '연', '채', '안',
    '빈', '설', '원', '해', '수', '란', '진', '현', '아', '은', '하',
];

const KR_MALE_NAMES = [
    '도현', '민준', '서준', '주원', '예준', '시우', '하준', '지호', '지훈', '건우',
    '현우', '우진', '선우', '유준', '연우', '정우', '승우', '민재', '현준', '준우',
    '준서', '시윤', '태윤', '도윤', '은우', '재민', '수현', '재원', '진우', '지우',
    '태현', '승현', '영훈', '동현', '성민', '성훈', '민성', '윤우', '규민', '재현',
    '승민', '기현', '호진', '찬영', '형준', '준혁', '시현', '상우', '대현', '지성',
    '유찬', '강민', '세준', '경민', '태민', '이준', '승호', '민규', '진호', '정훈',
    '은찬', '한결', '태오', '세현', '하율', '주안', '단우', '이안', '해성', '도원',
    '윤호', '재윤', '석진', '현성', '원준', '준호', '승환', '성현', '동욱', '민혁',
    '영준', '지환', '정민', '태훈', '찬우', '인성', '수호', '우현', '규현', '성준',
    '민호', '진혁', '상현', '재영', '우석', '준영', '지한', '서진', '태양', '은성',
    '윤성', '강현', '다온', '도경', '동하', '류현', '무현', '범준', '서우', '성빈',
    '세훈', '수혁', '승원', '시완', '아론', '연준', '예성', '용현', '우빈', '원재',
    '유건', '윤재', '은호', '이현', '인우', '재우', '재호', '정현', '준기', '진서',
    '찬민', '태성', '하민', '한빈', '현민', '호준', '효성', '태건', '승재', '지안',
    // 일상형·중간 지대 & 엄선 특수음절 이름
    '현명', '태경', '기범', '정헌', '윤기', '도겸', '성욱', '승욱', '재경', '건희',
    '준석', '민석', '찬희', '석현', '도형', '현승', '규태', '인호', '선호', '지섭',
    '동재', '영재', '세진', '정환', '승범', '한솔', '이든', '재훈', '상훈', '민욱',
    '준희', '태욱', '경호', '성우', '현석', '재석', '영민', '동훈', '승훈', '지완',
    '도훈', '영진', '진성', '찬호', '원석', '민수', '성수', '시완',
];

const KR_MODERN_M_1 = [
    '현', '율', '빈', '건', '진', '훈', '혁', '찬', '준', '원', '우',
    '민', '산', '강', '호', '성', '윤', '영', '인', '재',
];

// ── 옛날 여자 / 옛날 남자 (60~70년대·초기 80년대 정취의 어른 이름) ───────────────
const KR_RETRO_F_2 = [
    '숙희', '미숙', '영희', '정희', '명희', '은희', '선희', '연희', '진희', '경희',
    '현희', '수희', '문희', '성희', '혜숙', '현숙', '정숙', '영숙', '경숙', '인숙',
    '명숙', '순희', '미영', '미경', '선미', '영미', '은미', '정미', '혜미', '수미',
    '은영', '선영', '혜영', '화영', '미선', '은선', '혜선',
    '유선', '경선', '영선', '명선', '은경', '혜경', '수경', '선경', '유경',
    '문경', '인경', '재경', '애경', '수정', '은정', '미정', '유정',
    '효정', '희정', '경아', '선아', '정아', '은아', '영아',
    '혜진', '영진', '명진', '미진', '은주', '현주', '영주',
    '선주', '명주', '혜주', '미란', '영란',
    '숙란', '혜란', '옥란', '경란', '수련', '혜련', '정연', '미연',
    '인애', '순애', '영애', '정애', '명애', '경애', '혜옥', '선옥', '정옥', '명옥',
    '순옥', '미화', '정화', '선화', '영화', '경화', '은실', '진실', '성실',
    '영인', '경혜', '은혜', '순혜', '정혜', '영혜', '인혜',
    '윤희', '송희', '난희', '해숙', '윤숙', '승희', '명혜', '정인', '연숙', '소희', '정란',
];

const KR_RETRO_F_1 = [
    '란', '숙', '희', '영', '선', '옥', '화', '애', '순', '미', '연', '혜',
];

const KR_RETRO_M_2 = [
    '현규', '성규', '민규', '인규', '태규', '진규', '동규', '재규', '상규', '영규',
    '철수', '영수', '성수', '경수', '진수', '명수', '정수', '현수', '기수', '병수',
    '영호', '성호', '정호', '경호', '진호', '인호', '명호', '철호', '상호',
    '동호', '원호', '재호', '석호', '태호', '영훈', '성훈', '정훈', '상훈',
    '경훈', '병훈', '기훈', '동훈', '성우', '정우', '상우', '영우',
    '동우', '재우', '병우', '영진', '성진', '동진',
    '상진', '명진', '원진', '형진', '영석', '현석', '인석', '우석', '민석',
    '준석', '경석', '재석', '태석', '기석', '영준', '성준', '형준', '동준',
    '상준', '명준', '원준', '영식', '경식', '정식', '현식', '상식', '인식', '원식',
    '성환', '영환', '정환', '명환', '재환', '경환', '영철', '성철',
    '현철', '명철', '원철', '기철', '재철', '병철', '상철', '인성', '진성', '우성',
    '기성', '종현', '종호', '종훈', '종수', '종민',
    '종원', '종석', '종우', '종진', '창훈', '창호', '창수', '창민', '창현', '문수',
    '문호', '문석', '도영', '기영', '덕우', '홍석', '범수', '영재', '상현', '윤석',
    '승호', '승환',
];

const KR_RETRO_M_1 = [
    '규', '호', '석', '진', '영', '철', '수', '우', '성', '훈', '원', '환', '현', '민', '식', '태',
];

// ── 시대물 여자 / 시대물 남자 (사극·동양풍·무협·선협 장르 불문) ───────────────────
const KR_PERIOD_F_2 = [
    '연화', '설화', '월영', '청아', '백설', '은하', '비연', '소연', '채련', '유화',
    '옥련', '화연', '매화', '난향', '설희', '연희', '명월', '추월', '단아', '서연',
    '수련', '청련', '백련', '홍련', '자운', '청운', '은설', '소월', '운희', '가연',
    '혜연', '단향', '여울', '아란', '소란', '월하', '설하', '연하', '비설', '설아',
    '화영', '채영', '영란', '옥란', '선화', '명화', '청화', '춘향', '유란', '서하',
    '해연', '세연', '선아', '효린', '소영', '지연', '연수', '은향', '사월', '연옥',
    '금옥', '진옥', '서윤', '현서', '혜원', '정화', '인화', '덕희', '경화', '명혜',
    '숙연', '은비', '유월', '오월', '하영', '연비', '설란', '청란', '초연', '단비',
    '설빈', '예빈', '연빈', '소담', '향란', '운아', '서아', '설영', '화란', '옥선',
    '금란', '채화', '진화', '비향', '여진', '현아', '수화', '청하', '하란', '선영',
];

const KR_PERIOD_F_1 = [
    '설', '화', '련', '월', '향', '옥', '비', '린', '란', '채',
    '운', '아', '소', '영', '청', '연', '서', '은', '홍', '매',
];

const KR_PERIOD_M_2 = [
    '무영', '청운', '진혁', '현운', '백호', '창현', '유현', '도현', '수혁', '명훈',
    '승현', '준혁', '성현', '태현', '재헌', '서진', '지헌', '연호', '강혁', '운혁',
    '백현', '청명', '묵연', '현묵', '서운', '검우', '비류', '천우', '천명', '천휘',
    '무진', '무극', '적운', '한결', '도원', '도윤', '윤우', '서헌', '해원', '휘성',
    '청풍', '서풍', '담덕', '세현', '세진', '원우', '원진', '명준', '성준', '강호',
    '진우', '철우', '의현', '경현', '인우', '정우', '상현', '덕현', '윤성', '해성',
    '기현', '영휘', '휘준', '찬혁', '율현', '헌우', '우헌', '서휘', '은휘', '묵휘',
    '청현', '연우', '석훈', '진헌', '담우', '담현', '백진', '백강', '적혁', '운휘',
    '설운', '은우', '한울', '호연', '시헌', '정헌', '동현', '규현', '하진', '승휘',
    '도휘', '성휘', '강휘', '주원', '재윤', '도광', '태휘', '서경', '수현', '현진',
];

const KR_PERIOD_M_1 = [
    '운', '혁', '현', '진', '강', '연', '림', '휘', '준', '설',
    '백', '청', '혼', '묵', '산', '풍', '영', '류', '헌', '율',
];

const EN_FEMALE_NAMES = [
    'Evelyn', 'Clara', 'Violet', 'Alice', 'Eleanor', 'Nora', 'Iris', 'Charlotte',
    'Audrey', 'Lydia', 'Vivienne', 'Camille', 'Margot', 'Celeste', 'Beatrice', 'Daphne',
    'Hannah', 'Ruby', 'Stella', 'Naomi', 'Phoebe', 'Hazel', 'Julia', 'Madeline',
    'Sienna', 'Josephine', 'Freya', 'Valerie', 'Grace', 'Sophie', 'Elena', 'Claire',
    'Natalie', 'Lucy', 'Emma', 'Olivia', 'Amelia', 'Chloe', 'Abigail', 'Savannah',
    'Tessa', 'Genevieve', 'Juliette', 'Rosalie', 'Penelope', 'Sylvia', 'Fiona', 'Matilda',
    'Adelaide', 'Meredith', 'Helena', 'Cassandra', 'Lillian', 'Caroline', 'Bianca', 'Miranda',
    'Lorelei', 'Estelle', 'Ramona', 'Gwendolyn', 'Sabrina', 'Serena', 'Valeria', 'Nadia',
    'Zoe', 'Harper', 'Aria', 'Scarlett', 'Victoria', 'Aurora', 'Isabelle', 'Celine',
    'Gabrielle', 'Margaux', 'Anastasia', 'Brielle', 'Colette', 'Delilah', 'Elodie', 'Flora',
    'Georgia', 'Heather', 'Ivy', 'Jocelyn', 'Katherine', 'Leah', 'Maeve', 'Noelle',
    'Ophelia', 'Paige', 'Quinn', 'Rachel', 'Summer', 'Tabitha', 'Vanessa', 'Wendy',
    'Aurelia', 'Beatrix', 'Claudia', 'Diana', 'Esther', 'Felicity', 'Gemma', 'Hope',
    'Ingrid', 'Jasmine', 'Kira', 'Laura', 'Melissa', 'Nina', 'Octavia', 'Paulina',
    'Rebecca', 'Simone', 'Theresa', 'Veronica', 'Whitney', 'Yvette', 'Zara', 'Rose',
    'Louise', 'Margaret', 'Marianne', 'Miriam', 'Priscilla', 'Ruth', 'Vera',
    'Astrid', 'Blair', 'Blythe', 'Cora', 'Corinne', 'Dahlia', 'Darcy', 'Edith',
    'Elise', 'Esme', 'Faye', 'Fern', 'Greer', 'Imogen', 'Jade', 'June',
    'Laurel', 'Lenora', 'Linnea', 'Lorna', 'Mabel', 'Maren', 'Marlowe', 'Maude',
    'Maxine', 'Moira', 'Odette', 'Opal', 'Pearl', 'Petra', 'Rhea', 'Romilly',
    'Sadie', 'Selene', 'Sloane', 'Sybil', 'Sylvie', 'Talia', 'Tamsin', 'Thea',
    'Willa', 'Wren', 'Yara', 'Zelda',
];

const EN_MALE_NAMES = [
    'Arthur', 'Julian', 'Sebastian', 'Theodore', 'Nathaniel', 'Oliver', 'Liam', 'Ethan',
    'Lucas', 'Henry', 'Daniel', 'Caleb', 'Gabriel', 'Adrian', 'Leo', 'Thomas',
    'Benjamin', 'Samuel', 'Nicholas', 'Vincent', 'Victor', 'Damian', 'Dominic', 'Elliot',
    'Alistair', 'Gideon', 'Kieran', 'Rowan', 'Felix', 'Colin', 'Miles', 'Owen',
    'Simon', 'Jasper', 'Marcus', 'Malcolm', 'Tristan', 'Harrison', 'Everett', 'Graham',
    'Bennett', 'Desmond', 'Lawrence', 'Raphael', 'Edmund', 'Lucian', 'Wesley', 'Nolan',
    'Emmett', 'Lachlan', 'Isaac', 'Ezra', 'Hugo', 'Declan', 'Conrad', 'Dorian',
    'Philip', 'Frederick', 'Jonathan', 'Garrett', 'Logan', 'Wyatt', 'Brooks', 'Xavier',
    'Jonas', 'Elias', 'Alexander', 'Andrew', 'Anthony', 'August', 'Beckett', 'Callum',
    'Cameron', 'Charles', 'Christian', 'Christopher', 'Cole', 'Connor', 'David', 'Dean',
    'Edward', 'Edwin', 'Elliott', 'Eric', 'Evan', 'Fabian', 'Finn', 'Francis',
    'Gavin', 'George', 'Grant', 'Gregory', 'Harvey', 'Hector', 'Ian', 'Jack',
    'Jacob', 'James', 'Jason', 'Jeremy', 'Joel', 'Joseph', 'Joshua', 'Jude',
    'Kenneth', 'Kevin', 'Killian', 'Landon', 'Leon', 'Leonard', 'Louis', 'Luke',
    'Martin', 'Mason', 'Matthew', 'Max', 'Michael', 'Morgan', 'Nathan', 'Oscar',
    'Patrick', 'Paul', 'Peter', 'Quentin', 'Raymond', 'Reuben', 'Richard', 'Robert',
    'Roman', 'Ronan', 'Russell', 'Ryan', 'Seth', 'Silas', 'Spencer', 'Stephen',
    'Sterling', 'Tobias', 'Travis', 'Trevor', 'Valentin', 'Walter', 'Warren', 'William',
    'Alden', 'Alec', 'Ambrose', 'Ansel', 'Archer', 'Asher', 'Atlas', 'Barnaby',
    'Beau', 'Blaine', 'Bram', 'Byron', 'Caius', 'Callan', 'Caspar', 'Cassian',
    'Cecil', 'Cedric', 'Clark', 'Clive', 'Clyde', 'Corbin', 'Cormac', 'Cyrus',
    'Damon', 'Dante', 'Darius', 'Dashiell', 'Duncan', 'Ellis', 'Emil', 'Evander',
    'Flynn', 'Forrest', 'Fraser', 'Gareth', 'Giles', 'Griffin', 'Heath', 'Hugh',
    'Idris', 'Ivor', 'Jerome', 'Jesse', 'Julius', 'Kane', 'Kendrick', 'Lance',
    'Leander', 'Leland', 'Lincoln', 'Linus', 'Lorcan', 'Magnus', 'Marcel', 'Milo',
    'Montague', 'Niall', 'Noel', 'Orson', 'Otis', 'Percy', 'Pierce', 'Preston',
    'Quincy', 'Reid', 'Remy', 'Rhys', 'Roderick', 'Roland', 'Rupert', 'Samson',
    'Sawyer', 'Soren', 'Stellan', 'Sylvester', 'Thaddeus', 'Vance', 'Vaughn', 'Vernon',
    'Wade', 'Winston', 'Zane',
];

const EN_SURNAMES = [
    'Miller', 'Anderson', 'Bennett', 'Hayes', 'Collins', 'Stewart', 'Sullivan', 'Brooks',
    'Carter', 'Morgan', 'Reed', 'Foster', 'Fletcher', 'Parker', 'Ward', 'Palmer',
    'Mercer', 'Vance', 'Sterling', 'Caldwell', 'Hawthorne', 'Sinclair', 'Thornton', 'Whitaker',
    'Montgomery', 'Callahan', 'Fitzgerald', 'Donovan', 'Gallagher', 'Holloway', 'Kensington', 'Carrington',
    'Lockwood', 'Ashford', 'Bellamy', 'Monroe', 'Reynolds', 'Cooper', 'Edwards', 'Hughes',
    'Sanders', 'Griffin', 'Bryant', 'Hamilton', 'Spencer', 'Walsh', 'Mitchell', 'Rogers',
    'Powell', 'Campbell', 'Bailey', 'Coleman', 'Graham', 'Jenkins', 'Perry', 'Butler',
    'Barnes', 'Henderson', 'Fisher', 'Crawford', 'Adams', 'Alexander', 'Allen', 'Armstrong',
    'Austin', 'Baker', 'Barker', 'Barrett', 'Barton', 'Baxter', 'Becker', 'Bell',
    'Bishop', 'Blackwood', 'Blair', 'Blake', 'Bowen', 'Bradley', 'Bradshaw', 'Brennan',
    'Burton', 'Byrne', 'Cameron', 'Carey', 'Carlisle', 'Carlson', 'Carpenter', 'Carroll',
    'Chambers', 'Chandler', 'Chapman', 'Chase', 'Clark', 'Clarke', 'Clayton', 'Clements',
    'Clifford', 'Collier', 'Conway', 'Cook', 'Cross', 'Cunningham', 'Curtis', 'Dalton',
    'Daniels', 'Davenport', 'Davidson', 'Davies', 'Davis', 'Dawson', 'Dean', 'Delaney',
    'Dixon', 'Douglas', 'Doyle', 'Drake', 'Duncan', 'Dunn', 'Elliott', 'Ellis',
    'Emerson', 'Evans', 'Farrell', 'Ferguson', 'Fields', 'Finch', 'Fleming', 'Ford',
    'Fox', 'Franklin', 'Fraser', 'Freeman', 'Frost', 'Fuller', 'Gardner', 'Garner',
    'Gibson', 'Gilbert', 'Gordon', 'Grant', 'Graves', 'Gray', 'Green', 'Greene',
    'Hale', 'Hall', 'Hancock', 'Harding', 'Hardy', 'Harper', 'Harris', 'Harrison',
    'Hart', 'Harvey', 'Hastings', 'Hayden', 'Heath', 'Hicks', 'Higgins', 'Hill',
    'Hoffman', 'Holland', 'Holmes', 'Holt', 'Hopkins', 'Howard', 'Hudson', 'Hunt',
    'Hunter', 'Irwin', 'Jackson', 'Jacobs', 'Jameson', 'Jennings', 'Jensen', 'Johns',
    'Johnson', 'Johnston', 'Jones', 'Jordan', 'Keller', 'Kelly', 'Kendall', 'Kennedy',
    'Kerr', 'King', 'Knight', 'Lambert', 'Lancaster', 'Lane', 'Langford', 'Lawrence',
    'Lawson', 'Lee', 'Lennox', 'Leonard', 'Lewis', 'Lindsay', 'Lloyd', 'Logan',
    'Long', 'Lowe', 'Lucas', 'Lynch', 'Lyons', 'MacAllister', 'Mackenzie', 'Maddox',
    'Malone', 'Manning', 'Marsh', 'Marshall', 'Martin', 'Mason', 'Mathews', 'Matthews',
    'Maxwell', 'McCarthy', 'McDonald', 'McGregor', 'McKay', 'McKenzie', 'Meyer', 'Miles',
    'Mills', 'Moore', 'Moran', 'Morris', 'Morrison', 'Morton', 'Murphy', 'Murray',
    'Myers', 'Nash', 'Nelson', 'Newman', 'Newton', 'Nichols', 'Nolan', 'Norman',
    'Norris', 'Norton', 'O\'Brien', 'O\'Connor', 'Oliver', 'Olson', 'Osborne', 'Owen',
    'Owens', 'Page', 'Payne', 'Pearson', 'Perkins', 'Peters', 'Peterson', 'Phillips',
    'Pierce', 'Porter', 'Potter', 'Preston', 'Price', 'Quinn', 'Ramsey', 'Randall',
    'Ray', 'Raymond', 'Reese', 'Reid', 'Rhodes', 'Rice', 'Richards', 'Richardson',
    'Riley', 'Roberts', 'Robertson', 'Robinson', 'Ross', 'Rowe', 'Russell', 'Ryan',
    'Saunders', 'Sawyer', 'Schmidt', 'Scott', 'Sharp', 'Shaw', 'Shelton', 'Shepherd',
    'Sheridan', 'Sherman', 'Shields', 'Simmons', 'Simpson', 'Sims', 'Sloan', 'Smith',
    'Snyder', 'Stafford', 'Stanley', 'Steele', 'Stephens', 'Stevens', 'Stevenson', 'Stone',
    'Strickland', 'Strong', 'Sutton', 'Swanson', 'Tate', 'Taylor', 'Terry', 'Thomas',
    'Thompson', 'Thomson', 'Todd', 'Townsend', 'Tucker', 'Turner', 'Tyler', 'Vaughan',
    'Vaughn', 'Vincent', 'Wade', 'Wagner', 'Walker', 'Wallace', 'Walls', 'Walters',
    'Walton', 'Warner', 'Warren', 'Washington', 'Waters', 'Watkins', 'Watson', 'Watts',
    'Weaver', 'Webb', 'Weber', 'Webster', 'Wells', 'West', 'Wheeler', 'White',
    'Whitley', 'Whitney', 'Wilder', 'Wilkins', 'Wilkinson', 'Williams', 'Williamson', 'Willis',
    'Wilson', 'Winters', 'Wise', 'Wolfe', 'Wood', 'Woods', 'Woodward', 'Wright',
    'Wyatt', 'Yates', 'Young', 'Zimmerman',
];

const EN_SURNAME_ROOTS = [
    'Ash', 'Black', 'Bright', 'Broad', 'Brook', 'Clear', 'Cold', 'Fair', 'Fox', 'Gold',
    'Green', 'Hart', 'Hawk', 'High', 'Hollow', 'Iron', 'Kings', 'Lake', 'Long', 'North',
    'Oak', 'Ravens', 'Red', 'River', 'Rose', 'Silver', 'South', 'Stone', 'Storm', 'Summer',
    'Thorn', 'West', 'White', 'Wild', 'Wind', 'Winter', 'Wood',
];

const EN_SURNAME_SUFFIXES = [
    'bourne', 'brook', 'cliff', 'croft', 'dale', 'field', 'ford', 'gate', 'grave', 'hall',
    'ham', 'haven', 'hill', 'hurst', 'land', 'ley', 'man', 'mere', 'mont', 'more',
    'ridge', 'shaw', 'shire', 'stone', 'thorpe', 'ton', 'vale', 'wall', 'ward', 'well',
    'wick', 'wood', 'worth',
];

const KR_POOLS = {
    modern_f: {
        surnames2: KR_DOUBLE_SURNAMES,
        given1: [...new Set(KR_MODERN_F_1)],
        given2: [...new Set(KR_FEMALE_NAMES)],
        syllableGroups: [
            {
                weight: 55,
                first: ['서', '하', '지', '민', '수', '윤', '채', '예', '다', '소', '유', '시', '나', '가', '아', '연', '은', '주', '세', '혜', '보', '해', '희', '태'],
                second: ['연', '윤', '아', '은', '율', '진', '원', '안', '린', '서', '빈', '영', '희', '민', '인', '현', '림', '나', '주', '지', '혜', '정', '유', '하', '경'],
            },
            {
                weight: 45,
                first: ['현', '태', '선', '정', '승', '규', '지', '서', '하', '세', '유', '수', '민', '윤', '은', '보', '채', '시', '영', '인', '원', '해', '소', '다', '경', '주', '혜'],
                second: ['명', '경', '원', '현', '율', '진', '서', '윤', '영', '정', '민', '인', '하', '희', '아', '지', '주', '수', '선', '은', '연', '완', '혜'],
            },
        ],
    },
    modern_m: {
        surnames2: KR_DOUBLE_SURNAMES,
        given1: [...new Set(KR_MODERN_M_1)],
        given2: [...new Set(KR_MALE_NAMES)],
        syllableGroups: [
            {
                weight: 50,
                first: ['도', '민', '서', '주', '시', '하', '지', '건', '현', '우', '선', '유', '정', '승', '준', '태', '은', '재', '수', '해', '단', '찬', '한', '세'],
                second: ['우', '준', '현', '윤', '원', '호', '훈', '진', '민', '서', '찬', '율', '안', '성', '건', '하', '빈', '혁', '완', '재'],
            },
            {
                weight: 50,
                first: ['현', '태', '기', '성', '규', '재', '승', '정', '윤', '동', '상', '경', '강', '원', '석', '영', '호', '찬', '형', '준', '진', '우', '인', '선', '도', '명', '범', '종'],
                second: ['명', '경', '헌', '기', '범', '겸', '재', '원', '현', '성', '석', '혁', '훈', '호', '준', '진', '우', '민', '규', '환', '완', '건', '율', '찬', '운', '영', '욱', '태', '승'],
            },
        ],
    },
    retro_f: {
        surnames2: KR_DOUBLE_SURNAMES,
        given1: [...new Set(KR_RETRO_F_1)],
        given2: [...new Set(KR_RETRO_F_2)],
        syllableGroups: [
            {
                weight: 100,
                first: ['숙', '미', '영', '정', '명', '은', '선', '연', '진', '경', '현', '수', '문', '성', '혜', '인', '순', '화', '애', '효', '희', '옥', '송', '난', '윤', '해', '승'],
                second: ['희', '숙', '영', '경', '미', '선', '정', '진', '주', '원', '란', '련', '연', '애', '옥', '화', '실', '혜', '순'],
            },
        ],
    },
    retro_m: {
        surnames2: KR_DOUBLE_SURNAMES,
        given1: [...new Set(KR_RETRO_M_1)],
        given2: [...new Set(KR_RETRO_M_2)],
        syllableGroups: [
            {
                weight: 100,
                first: ['현', '성', '인', '태', '진', '동', '재', '상', '영', '철', '경', '명', '정', '기', '병', '원', '석', '승', '우', '형', '종', '창', '문', '선', '도', '윤', '홍', '범'],
                second: ['규', '수', '호', '훈', '우', '진', '석', '식', '환', '철', '성', '현', '원', '기', '영', '민', '준', '재'],
            },
        ],
    },
    period_f: {
        givenOnly: true,
        surnames2: [],
        given1: [...new Set(KR_PERIOD_F_1)],
        given2: [...new Set(KR_PERIOD_F_2)],
        syllableGroups: [
            {
                weight: 100,
                first: ['연', '설', '월', '청', '백', '은', '비', '소', '채', '유', '옥', '화', '매', '난', '명', '추', '단', '서', '수', '홍', '자', '운', '가', '혜', '아', '영', '선', '춘', '해', '세', '효', '지', '사', '금', '진', '현', '정', '인', '덕', '경', '숙', '오', '하', '초', '예', '향'],
                second: ['화', '영', '아', '설', '하', '연', '련', '향', '희', '월', '운', '란', '울', '옥', '윤', '서', '원', '혜', '비', '빈', '담', '선', '수', '진', '린', '매', '주', '심', '홍', '류'],
            },
        ],
    },
    period_m: {
        givenOnly: true,
        surnames2: [],
        given1: [...new Set(KR_PERIOD_M_1)],
        given2: [...new Set(KR_PERIOD_M_2)],
        syllableGroups: [
            {
                weight: 100,
                first: ['무', '청', '진', '현', '백', '창', '유', '도', '수', '명', '승', '준', '성', '태', '재', '서', '지', '연', '강', '운', '묵', '검', '비', '천', '적', '한', '윤', '해', '휘', '담', '세', '원', '철', '의', '경', '인', '정', '상', '덕', '기', '영', '찬', '율', '헌', '우', '은', '석', '설', '호', '시', '동', '규', '하', '주'],
                second: ['영', '운', '혁', '호', '현', '훈', '헌', '진', '명', '연', '묵', '우', '류', '휘', '극', '결', '원', '윤', '성', '풍', '덕', '준', '강', '석', '울', '광', '경', '산', '림', '천', '랑', '혼'],
            },
        ],
    },
};

// 영어 본명 ↔ 애칭 양방향 사전: [본명, 성별('f'|'m'), 애칭 배열]
const EN_NICKNAME_ENTRIES = [
    // 여성 이름
    ['Abigail', 'f', ['Abby', 'Abbie', 'Gail']],
    ['Adelaide', 'f', ['Addy', 'Ada', 'Adele', 'Della']],
    ['Adrienne', 'f', ['Adri']],
    ['Alexandra', 'f', ['Alex', 'Lexi', 'Lex', 'Ali', 'Sasha', 'Sandra', 'Sandy']],
    ['Alice', 'f', ['Ali', 'Allie', 'Lissie']],
    ['Allison', 'f', ['Allie', 'Ally', 'Ali']],
    ['Amanda', 'f', ['Mandy', 'Amy']],
    ['Amelia', 'f', ['Amy', 'Mia', 'Mel', 'Millie', 'Lia']],
    ['Anastasia', 'f', ['Ana', 'Stacy', 'Tasha', 'Anya', 'Sia']],
    ['Andrea', 'f', ['Andi', 'Andy']],
    ['Angela', 'f', ['Angie']],
    ['Angelica', 'f', ['Angie', 'Angel']],
    ['Annabelle', 'f', ['Anna', 'Annie', 'Belle', 'Bella', 'Elle']],
    ['Anne', 'f', ['Annie', 'Nan', 'Nancy']],
    ['Arielle', 'f', ['Ari', 'Elle', 'Ellie']],
    ['Ashley', 'f', ['Ash']],
    ['Aurora', 'f', ['Rory', 'Aura']],
    ['Barbara', 'f', ['Barb', 'Barbie', 'Babs']],
    ['Beatrice', 'f', ['Bea', 'Bee', 'Trix', 'Trixie']],
    ['Beatrix', 'f', ['Bea', 'Trix', 'Trixie']],
    ['Bernadette', 'f', ['Bernie', 'Etta']],
    ['Bianca', 'f', ['Bea', 'Bia']],
    ['Bridget', 'f', ['Bree', 'Biddy']],
    ['Brielle', 'f', ['Bree', 'Elle']],
    ['Camilla', 'f', ['Cami', 'Cam', 'Millie', 'Milly']],
    ['Camille', 'f', ['Cami', 'Cam', 'Millie', 'Elle']],
    ['Caroline', 'f', ['Caro', 'Carrie', 'Cara', 'Lina']],
    ['Cassandra', 'f', ['Cass', 'Cassie', 'Cassy', 'Sandra', 'Sandy']],
    ['Catherine', 'f', ['Kate', 'Katie', 'Kat', 'Kathy', 'Kit', 'Kay']],
    ['Celeste', 'f', ['Cece', 'Celie']],
    ['Celine', 'f', ['Cece', 'Lina']],
    ['Charlotte', 'f', ['Charlie', 'Lottie', 'Char']],
    ['Christina', 'f', ['Chris', 'Chrissy', 'Tina', 'Christy']],
    ['Christine', 'f', ['Chris', 'Chrissy', 'Christy']],
    ['Clara', 'f', ['Clary']],
    ['Clarissa', 'f', ['Claire', 'Clary', 'Rissa']],
    ['Claudia', 'f', ['Claud']],
    ['Clementine', 'f', ['Clem', 'Clemmie', 'Tina']],
    ['Constance', 'f', ['Connie']],
    ['Courtney', 'f', ['Court']],
    ['Cynthia', 'f', ['Cindy', 'Cyn']],
    ['Danielle', 'f', ['Dani', 'Dan', 'Elle']],
    ['Deborah', 'f', ['Deb', 'Debbie']],
    ['Delilah', 'f', ['Lilah', 'Del', 'Della']],
    ['Diana', 'f', ['Di']],
    ['Dorothy', 'f', ['Dot', 'Dotty', 'Dolly', 'Dora']],
    ['Edith', 'f', ['Edie']],
    ['Elaine', 'f', ['Elle', 'Ellie', 'Lainey']],
    ['Eleanor', 'f', ['Ellie', 'Elle', 'Ella', 'Nora', 'Nell', 'Nellie', 'Lenore']],
    ['Elisabeth', 'f', ['Liz', 'Lizzie', 'Beth', 'Eliza', 'Elle', 'Lisa']],
    ['Elizabeth', 'f', ['Liz', 'Lizzie', 'Beth', 'Betty', 'Eliza', 'Elle', 'Bess', 'Libby', 'Liza']],
    ['Ellen', 'f', ['Elle', 'Ellie', 'Nell']],
    ['Elodie', 'f', ['Elle', 'Ellie', 'Dee']],
    ['Eloise', 'f', ['Elle', 'Ellie', 'Lou', 'Lulu']],
    ['Emily', 'f', ['Em', 'Emmie', 'Millie']],
    ['Emmeline', 'f', ['Em', 'Emma', 'Emmie', 'Lina']],
    ['Estelle', 'f', ['Elle', 'Ellie', 'Essie', 'Stella']],
    ['Esther', 'f', ['Essie', 'Esti']],
    ['Evelyn', 'f', ['Evie', 'Eve', 'Lyn']],
    ['Felicity', 'f', ['Flick', 'Lissie']],
    ['Fiona', 'f', ['Fi']],
    ['Florence', 'f', ['Flo', 'Flora', 'Flossie']],
    ['Frances', 'f', ['Fran', 'Frankie', 'Franny']],
    ['Francesca', 'f', ['Fran', 'Frankie', 'Cesca']],
    ['Gabriella', 'f', ['Gabby', 'Gaby', 'Ella', 'Brielle']],
    ['Gabrielle', 'f', ['Gabby', 'Gaby', 'Elle', 'Brielle']],
    ['Gemma', 'f', ['Gem', 'Em']],
    ['Genevieve', 'f', ['Gen', 'Ginny', 'Evie', 'Vivi', 'Jenny']],
    ['Georgia', 'f', ['Georgie', 'Gia', 'Gigi']],
    ['Geraldine', 'f', ['Gerry', 'Geri', 'Dina']],
    ['Gwendolyn', 'f', ['Gwen', 'Wendy', 'Winnie', 'Lyn']],
    ['Hannah', 'f', ['Han', 'Hanny']],
    ['Harriet', 'f', ['Hattie', 'Harry']],
    ['Helena', 'f', ['Helen', 'Lena', 'Elena', 'Nell']],
    ['Henrietta', 'f', ['Hettie', 'Etta', 'Henny']],
    ['Honora', 'f', ['Nora', 'Honor']],
    ['Imogen', 'f', ['Immy', 'Gen']],
    ['Ingrid', 'f', ['Inga']],
    ['Isabel', 'f', ['Izzy', 'Isa', 'Belle']],
    ['Isabella', 'f', ['Izzy', 'Bella', 'Belle', 'Isa', 'Elle']],
    ['Isabelle', 'f', ['Izzy', 'Belle', 'Bella', 'Isa', 'Elle']],
    ['Jacqueline', 'f', ['Jackie', 'Jacqui']],
    ['Jasmine', 'f', ['Jas', 'Jaz', 'Mina']],
    ['Jennifer', 'f', ['Jen', 'Jenny']],
    ['Jessica', 'f', ['Jess', 'Jessie']],
    ['Jocelyn', 'f', ['Joss', 'Lyn', 'Jo']],
    ['Josephine', 'f', ['Josie', 'Jo', 'Jojo', 'Joey']],
    ['Julia', 'f', ['Julie', 'Jules']],
    ['Juliette', 'f', ['Julie', 'Jules', 'Ettie']],
    ['Katherine', 'f', ['Kate', 'Katie', 'Kat', 'Kathy', 'Kit', 'Kay']],
    ['Kathleen', 'f', ['Kate', 'Katie', 'Kathy', 'Kay', 'Kat']],
    ['Kathryn', 'f', ['Kate', 'Katie', 'Kat', 'Kathy', 'Kay']],
    ['Kimberly', 'f', ['Kim', 'Kimmy']],
    ['Laura', 'f', ['Laurie', 'Lori']],
    ['Lauren', 'f', ['Laurie', 'Ren']],
    ['Leonora', 'f', ['Nora', 'Lenore', 'Leo']],
    ['Lillian', 'f', ['Lily', 'Lilly', 'Lil']],
    ['Lorelei', 'f', ['Lori', 'Rory', 'Lora']],
    ['Louise', 'f', ['Lou', 'Lulu']],
    ['Lucinda', 'f', ['Lucy', 'Cindy', 'Luce']],
    ['Lucy', 'f', ['Lulu', 'Luce']],
    ['Madeline', 'f', ['Maddie', 'Maddy', 'Lena']],
    ['Madison', 'f', ['Maddie', 'Maddy']],
    ['Maeve', 'f', ['Mae', 'Evie']],
    ['Margaret', 'f', ['Maggie', 'Meg', 'Peggy', 'Peg', 'Marge', 'Daisy', 'Greta', 'Rita']],
    ['Marianne', 'f', ['Mari', 'Anne', 'Annie']],
    ['Matilda', 'f', ['Tilly', 'Tilda', 'Mattie', 'Matti']],
    ['Maxine', 'f', ['Max']],
    ['Melanie', 'f', ['Mel']],
    ['Melissa', 'f', ['Mel', 'Missy', 'Lissa']],
    ['Meredith', 'f', ['Meri', 'Merry']],
    ['Michelle', 'f', ['Mich', 'Shelly', 'Elle']],
    ['Millicent', 'f', ['Millie', 'Milly']],
    ['Mirabelle', 'f', ['Mira', 'Belle', 'Bella', 'Elle']],
    ['Miranda', 'f', ['Mira', 'Randi', 'Mandy']],
    ['Miriam', 'f', ['Miri', 'Mimi', 'Mim']],
    ['Natalie', 'f', ['Nat', 'Nattie', 'Tali']],
    ['Natasha', 'f', ['Tasha', 'Nat', 'Tash']],
    ['Nicole', 'f', ['Nicki', 'Nicky', 'Nico']],
    ['Noelle', 'f', ['Elle', 'Nell', 'Noel']],
    ['Olivia', 'f', ['Liv', 'Livvy', 'Ollie', 'Via']],
    ['Ophelia', 'f', ['Lia', 'Phelia']],
    ['Pamela', 'f', ['Pam']],
    ['Patricia', 'f', ['Pat', 'Patty', 'Patsy', 'Tricia']],
    ['Paulina', 'f', ['Paula', 'Polly', 'Lina']],
    ['Penelope', 'f', ['Penny', 'Poppy', 'Nell']],
    ['Philippa', 'f', ['Pippa', 'Pip', 'Phil']],
    ['Priscilla', 'f', ['Cilla', 'Pris', 'Prissy']],
    ['Rachel', 'f', ['Rae', 'Rach']],
    ['Ramona', 'f', ['Mona', 'Romy']],
    ['Rebecca', 'f', ['Becca', 'Becky', 'Bec']],
    ['Rosalie', 'f', ['Rose', 'Rosie', 'Rosa']],
    ['Rosalind', 'f', ['Rose', 'Rosie', 'Linda']],
    ['Rose', 'f', ['Rosie', 'Rosa']],
    ['Rosemary', 'f', ['Rose', 'Rosie', 'Mary']],
    ['Sabrina', 'f', ['Bree', 'Rina', 'Brina']],
    ['Samantha', 'f', ['Sam', 'Sammy']],
    ['Sarah', 'f', ['Sally', 'Sadie']],
    ['Savannah', 'f', ['Sav', 'Savvy', 'Anna']],
    ['Scarlett', 'f', ['Scar', 'Letty']],
    ['Serena', 'f', ['Rena', 'Sera']],
    ['Simone', 'f', ['Sim', 'Mona']],
    ['Sophia', 'f', ['Sophie', 'Soph']],
    ['Stephanie', 'f', ['Steph', 'Stevie']],
    ['Susan', 'f', ['Sue', 'Suzy', 'Susie']],
    ['Suzanne', 'f', ['Sue', 'Suzy', 'Susie']],
    ['Sylvia', 'f', ['Sylvie', 'Syl']],
    ['Tabitha', 'f', ['Tabby', 'Tabs']],
    ['Tessa', 'f', ['Tess']],
    ['Theresa', 'f', ['Tess', 'Tessa', 'Terry', 'Tracy']],
    ['Valeria', 'f', ['Val', 'Lia']],
    ['Valerie', 'f', ['Val']],
    ['Vanessa', 'f', ['Nessa', 'Van', 'Vannie']],
    ['Veronica', 'f', ['Ronnie', 'Vera', 'Vero', 'Nica']],
    ['Victoria', 'f', ['Vicky', 'Vic', 'Tori', 'Vicki']],
    ['Vivienne', 'f', ['Viv', 'Vivi', 'Evie']],
    ['Winifred', 'f', ['Winnie', 'Freddie']],
    // 남성 이름
    ['Abraham', 'm', ['Abe', 'Bram']],
    ['Albert', 'm', ['Al', 'Bert', 'Bertie']],
    ['Alexander', 'm', ['Alex', 'Xander', 'Sasha', 'Sandy', 'Al']],
    ['Alfred', 'm', ['Al', 'Alf', 'Alfie', 'Fred']],
    ['Alistair', 'm', ['Al', 'Ali']],
    ['Andrew', 'm', ['Andy', 'Drew']],
    ['Anthony', 'm', ['Tony', 'Ant']],
    ['Arthur', 'm', ['Art', 'Artie']],
    ['August', 'm', ['Auggie', 'Gus']],
    ['Augustus', 'm', ['Auggie', 'Gus']],
    ['Bartholomew', 'm', ['Bart', 'Bat']],
    ['Beckett', 'm', ['Beck']],
    ['Benjamin', 'm', ['Ben', 'Benny', 'Benji']],
    ['Bernard', 'm', ['Bernie', 'Ben']],
    ['Bradley', 'm', ['Brad']],
    ['Caleb', 'm', ['Cal']],
    ['Callum', 'm', ['Cal']],
    ['Calvin', 'm', ['Cal']],
    ['Cameron', 'm', ['Cam', 'Ron']],
    ['Cassian', 'm', ['Cass', 'Ian']],
    ['Cedric', 'm', ['Ced', 'Rick']],
    ['Charles', 'm', ['Charlie', 'Chuck', 'Chaz']],
    ['Christian', 'm', ['Chris', 'Kit']],
    ['Christopher', 'm', ['Chris', 'Topher', 'Kit']],
    ['Conrad', 'm', ['Con', 'Rad']],
    ['Cyrus', 'm', ['Cy']],
    ['Damon', 'm', ['Dame']],
    ['Daniel', 'm', ['Dan', 'Danny']],
    ['Dashiell', 'm', ['Dash']],
    ['David', 'm', ['Dave', 'Davey', 'Davy']],
    ['Desmond', 'm', ['Des']],
    ['Dominic', 'm', ['Dom', 'Nic']],
    ['Donald', 'm', ['Don', 'Donnie']],
    ['Douglas', 'm', ['Doug']],
    ['Edmund', 'm', ['Ed', 'Eddie', 'Ned', 'Ted']],
    ['Edward', 'm', ['Ed', 'Eddie', 'Ned', 'Ted', 'Teddy']],
    ['Edwin', 'm', ['Ed', 'Eddie', 'Win']],
    ['Elias', 'm', ['Eli']],
    ['Elijah', 'm', ['Eli']],
    ['Elliot', 'm', ['Eli']],
    ['Elliott', 'm', ['Eli']],
    ['Ernest', 'm', ['Ernie']],
    ['Eugene', 'm', ['Gene']],
    ['Evander', 'm', ['Evan', 'Van', 'Ander']],
    ['Francis', 'm', ['Frank', 'Frankie', 'Fran']],
    ['Franklin', 'm', ['Frank', 'Frankie']],
    ['Frederick', 'm', ['Fred', 'Freddy', 'Freddie', 'Fritz']],
    ['Gabriel', 'm', ['Gabe', 'Gabby']],
    ['Gerald', 'm', ['Gerry', 'Jerry']],
    ['Gideon', 'm', ['Gid']],
    ['Gilbert', 'm', ['Gil', 'Bert']],
    ['Gregory', 'm', ['Greg', 'Rory']],
    ['Harold', 'm', ['Hal', 'Harry']],
    ['Harrison', 'm', ['Harry', 'Harris']],
    ['Henry', 'm', ['Hal', 'Harry', 'Hank']],
    ['Herbert', 'm', ['Herb', 'Bert', 'Bertie']],
    ['Jack', 'm', ['Jackie']],
    ['Jackson', 'm', ['Jack', 'Jax']],
    ['Jacob', 'm', ['Jake', 'Coby']],
    ['James', 'm', ['Jim', 'Jimmy', 'Jamie']],
    ['Jason', 'm', ['Jay', 'Jase']],
    ['Jeremiah', 'm', ['Jerry', 'Jem']],
    ['Jeremy', 'm', ['Jerry', 'Jem']],
    ['John', 'm', ['Jack', 'Johnny', 'Jon']],
    ['Jonathan', 'm', ['Jon', 'Jonny', 'Nathan', 'Nate']],
    ['Joseph', 'm', ['Joe', 'Joey', 'Jo']],
    ['Joshua', 'm', ['Josh']],
    ['Julian', 'm', ['Jules', 'Ian']],
    ['Kenneth', 'm', ['Ken', 'Kenny']],
    ['Kevin', 'm', ['Kev']],
    ['Laurence', 'm', ['Larry', 'Laurie']],
    ['Lawrence', 'm', ['Larry', 'Laurie', 'Lawrie']],
    ['Leonard', 'm', ['Leo', 'Len', 'Lenny']],
    ['Leonardo', 'm', ['Leo', 'Nardo']],
    ['Leopold', 'm', ['Leo', 'Poldi']],
    ['Lincoln', 'm', ['Linc']],
    ['Louis', 'm', ['Lou', 'Louie']],
    ['Lucas', 'm', ['Luke', 'Lou']],
    ['Lucian', 'm', ['Luke', 'Luc', 'Lucius']],
    ['Magnus', 'm', ['Mag', 'Gus']],
    ['Malcolm', 'm', ['Mal', 'Mac']],
    ['Marcus', 'm', ['Marc', 'Mark']],
    ['Martin', 'm', ['Marty']],
    ['Matthew', 'm', ['Matt', 'Matty']],
    ['Maximilian', 'm', ['Max']],
    ['Maximus', 'm', ['Max']],
    ['Maxwell', 'm', ['Max']],
    ['Michael', 'm', ['Mike', 'Mikey', 'Mick', 'Mickey']],
    ['Montague', 'm', ['Monty']],
    ['Nathan', 'm', ['Nate', 'Nat']],
    ['Nathaniel', 'm', ['Nate', 'Nat', 'Nathan', 'Than']],
    ['Nicholas', 'm', ['Nick', 'Nicky', 'Nico']],
    ['Oliver', 'm', ['Ollie', 'Olly']],
    ['Patrick', 'm', ['Pat', 'Paddy', 'Rick']],
    ['Percival', 'm', ['Percy']],
    ['Peter', 'm', ['Pete']],
    ['Philip', 'm', ['Phil', 'Pip']],
    ['Quentin', 'm', ['Quin', 'Q']],
    ['Raphael', 'm', ['Raph', 'Rafe']],
    ['Raymond', 'm', ['Ray']],
    ['Reuben', 'm', ['Rube', 'Ben']],
    ['Richard', 'm', ['Rich', 'Richie', 'Rick', 'Ricky', 'Dick']],
    ['Robert', 'm', ['Rob', 'Robbie', 'Bob', 'Bobby', 'Bert']],
    ['Roderick', 'm', ['Rod', 'Roddy', 'Rick']],
    ['Roland', 'm', ['Roly', 'Rollie']],
    ['Ronald', 'm', ['Ron', 'Ronnie']],
    ['Rupert', 'm', ['Rupe']],
    ['Russell', 'm', ['Russ']],
    ['Samson', 'm', ['Sam', 'Sammy']],
    ['Samuel', 'm', ['Sam', 'Sammy']],
    ['Sebastian', 'm', ['Seb', 'Sebby', 'Bash', 'Bastian']],
    ['Simon', 'm', ['Si']],
    ['Spencer', 'm', ['Spence']],
    ['Stephen', 'm', ['Steve', 'Stevie']],
    ['Steven', 'm', ['Steve', 'Stevie']],
    ['Stewart', 'm', ['Stew']],
    ['Sylvester', 'm', ['Sly', 'Syl']],
    ['Terence', 'm', ['Terry']],
    ['Thaddeus', 'm', ['Thad', 'Tad']],
    ['Theodore', 'm', ['Theo', 'Ted', 'Teddy']],
    ['Thomas', 'm', ['Tom', 'Tommy']],
    ['Timothy', 'm', ['Tim', 'Timmy']],
    ['Tobias', 'm', ['Toby']],
    ['Travis', 'm', ['Trav']],
    ['Trevor', 'm', ['Trev']],
    ['Valentin', 'm', ['Val']],
    ['Victor', 'm', ['Vic']],
    ['Vincent', 'm', ['Vince', 'Vinnie', 'Vin', 'Vinny']],
    ['Wallace', 'm', ['Wally']],
    ['Walter', 'm', ['Walt', 'Wally']],
    ['Wesley', 'm', ['Wes']],
    ['William', 'm', ['Will', 'Willy', 'Bill', 'Billy', 'Liam']],
    ['Winston', 'm', ['Win', 'Winnie']],
    ['Xavier', 'm', ['Xav', 'Zave']],
    ['Zachary', 'm', ['Zach', 'Zack']],
];

const POOLS = {
    enFemale: [...new Set([
        ...EN_FEMALE_NAMES,
        ...EN_NICKNAME_ENTRIES.filter(([, sex]) => sex === 'f').map(([name]) => name),
    ])],
    enMale: [...new Set([
        ...EN_MALE_NAMES,
        ...EN_NICKNAME_ENTRIES.filter(([, sex]) => sex === 'm').map(([name]) => name),
    ])],
    enSurname: [...new Set(EN_SURNAMES)],
};

const EN_NICK_BY_FULL = new Map();
const EN_FULL_BY_NICK = new Map();
const EN_NICK_SEARCH_INDEX = [];

(() => {
    const searchMap = new Map(); // lower -> { name, lower, sex }
    const trackSearchName = (name, sex) => {
        const lower = name.toLowerCase();
        const prev = searchMap.get(lower);
        if (!prev) {
            searchMap.set(lower, { name, lower, sex });
        } else if (prev.sex && prev.sex !== sex) {
            prev.sex = '';
        }
    };

    for (const [name, sex, rawNicks] of EN_NICKNAME_ENTRIES) {
        const nicks = [...new Set(rawNicks)];
        const lowerFull = name.toLowerCase();
        EN_NICK_BY_FULL.set(lowerFull, { name, sex, nicks });
        trackSearchName(name, sex);

        for (const nick of nicks) {
            const lowerNick = nick.toLowerCase();
            let list = EN_FULL_BY_NICK.get(lowerNick);
            if (!list) {
                list = [];
                EN_FULL_BY_NICK.set(lowerNick, list);
            }
            if (!list.some(entry => entry.name === name)) {
                list.push({ name, sex });
            }
            trackSearchName(nick, sex);
        }
    }

    for (const list of EN_FULL_BY_NICK.values()) {
        list.sort((a, b) => a.name.localeCompare(b.name));
    }
    EN_NICK_SEARCH_INDEX.push(
        ...[...searchMap.values()].sort((a, b) => a.name.localeCompare(b.name))
    );
})();

/**
 * 영어 이름 ↔ 애칭 양방향 오프라인 조회.
 * @param {string} rawQuery
 */
function lookupEnglishNicknames(rawQuery) {
    const query = String(rawQuery ?? '').trim();
    const q = query.toLowerCase();
    if (!q) {
        return { query: '', isEmpty: true, asFull: null, asNick: [], suggestions: [] };
    }

    const fullEntry = EN_NICK_BY_FULL.get(q);
    const asFull = fullEntry ? { name: fullEntry.name, sex: fullEntry.sex, items: fullEntry.nicks } : null;
    const asNick = EN_FULL_BY_NICK.get(q) || [];

    let suggestions = [];
    if (!asFull && asNick.length === 0 && q.length >= 2) {
        const prefix = [];
        const substr = [];
        for (const entry of EN_NICK_SEARCH_INDEX) {
            if (entry.lower.startsWith(q)) prefix.push({ name: entry.name, sex: entry.sex });
            else if (entry.lower.includes(q)) substr.push({ name: entry.name, sex: entry.sex });
        }
        suggestions = [...prefix, ...substr].slice(0, 24);
    }

    return { query, isEmpty: false, asFull, asNick, suggestions };
}

const NAMING_MODES = {
    kr: [
        { key: 'modern_f', short: '요즘', sex: 'f', title: '요즘 여자 이름 (성+이름)' },
        { key: 'modern_m', short: '요즘', sex: 'm', title: '요즘 남자 이름 (성+이름)' },
        { key: 'retro_f', short: '옛날', sex: 'f', title: '옛날 여자 이름 (성+이름)' },
        { key: 'retro_m', short: '옛날', sex: 'm', title: '옛날 남자 이름 (성+이름)' },
        { key: 'period_f', short: '시대물', sex: 'f', title: '시대물 여자 이름 (이름만)' },
        { key: 'period_m', short: '시대물', sex: 'm', title: '시대물 남자 이름 (이름만)' },
    ],
    en: [
        { key: 'female', short: '여자', sex: 'f', title: '여자 이름' },
        { key: 'male', short: '남자', sex: 'm', title: '남자 이름' },
        { key: 'surname', label: 'Family Name', title: '성 (Family Name)' },
        { key: 'nickname', label: '애칭', title: '영어 이름 ↔ 애칭 양방향 검색' },
    ],
};

const MAX_NAMING_HISTORY = 40;
const MAX_NAMING_HISTORY_LINES = 4;

let _namingState = {
    lang: 'kr',      // 'kr' | 'en'
    subMode: 'modern_f',
    lastSubMode: { kr: 'modern_f', en: 'female' },
    currentName: '',
    nicknameQuery: '',
    history: [],     // 최근 생성된 이름 히스토리 (최대 4줄 표시분 보관)
};

function decomposeHangul(ch) {
    if (!ch) return null;
    const code = ch.charCodeAt(0) - 0xAC00;
    if (code < 0 || code > 11171) return null;
    return {
        cho: Math.floor(code / 588),
        jung: Math.floor((code % 588) / 28),
        jong: code % 28,
    };
}

function isSonorantJong(jong) {
    return jong === 0 || jong === 4 || jong === 8 || jong === 16 || jong === 21;
}

// 음절 조합 이름의 음운 조화 판정 (뭉개짐·거친 받침 충돌·초성 반복 방지)
function isHarmoniousGivenPair(c1, c2) {
    if (!c1 || !c2 || c1 === c2) return false;
    const s1 = decomposeHangul(c1);
    const s2 = decomposeHangul(c2);
    if (!s1 || !s2) return false;
    if (s1.cho !== 11 && s1.cho === s2.cho) return false;
    if (s2.cho === 11) {
        if (s1.jong > 0 && s1.jong === s2.jong) return false;
        if (s1.jong === 0 && (s1.jung === s2.jung || (s1.jung === 17 && s2.jung === 13) || (s1.jung === 12 && s2.jung === 8))) return false;
    }
    if (!isSonorantJong(s1.jong) && !isSonorantJong(s2.jong)) return false;
    if (s1.jong === 1 && (s2.cho === 0 || s2.cho === 15)) return false;
    if ((s1.jong === 4 && s2.cho === 5) || (s1.jong === 8 && s2.cho === 2)) return false;
    return true;
}

// 성씨와 이름 첫 음절 간 발음 충돌 방지
function isHarmoniousSurnameAndGiven(surname, given) {
    if (!surname || !given) return false;
    const sChar = surname[surname.length - 1];
    const g1 = given[0];
    const g2 = given[1];
    if (sChar === g1 || surname === given) return false;
    const ss = decomposeHangul(sChar);
    const sg1 = decomposeHangul(g1);
    if (!ss || !sg1) return true;
    const sg2 = g2 ? decomposeHangul(g2) : null;
    if (ss.cho !== 11 && ss.cho === sg1.cho && ss.jung === sg1.jung) return false;
    if (ss.cho !== 11 && ss.cho === sg1.cho && ss.jong > 0 && ss.jong === sg1.jong) return false;
    if (!sg2 && ss.jung === sg1.jung && ss.jong > 0 && ss.jong === sg1.jong) return false;
    if (sg2 && ss.cho !== 11 && ss.cho === sg1.cho && ss.cho === sg2.cho) return false;
    if ((ss.jong === 4 && sg1.cho === 5) || (ss.jong === 8 && sg1.cho === 2)) return false;
    return true;
}

function randomInt(max) {
    if (max <= 1) return 0;
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        const buf = new Uint32Array(1);
        const limit = Math.floor(0x100000000 / max) * max;
        let x;
        do {
            crypto.getRandomValues(buf);
            x = buf[0];
        } while (x >= limit);
        return x % max;
    }
    return Math.floor(Math.random() * max);
}

function pickWeightedEntry(groups) {
    const total = groups.reduce((sum, g) => sum + g.weight, 0);
    let r = randomInt(total);
    for (const g of groups) {
        if (r < g.weight) return g;
        r -= g.weight;
    }
    return groups[0];
}

function pickKoreanSurname() {
    const tier = pickWeightedEntry(KR_SURNAME_TIERS);
    return tier.items[randomInt(tier.items.length)];
}

function rollKoreanTwoSyllableGiven(pool) {
    // 40% 검증된 완제품 풀 + 60% 음절 조립 + 음운 필터 하이브리드
    if (!pool.syllableGroups?.length || randomInt(100) < 40) {
        return pool.given2[randomInt(pool.given2.length)];
    }
    for (let attempt = 0; attempt < 24; attempt++) {
        const g = pickWeightedEntry(pool.syllableGroups);
        const c1 = g.first[randomInt(g.first.length)];
        const c2 = g.second[randomInt(g.second.length)];
        const cand = c1 + c2;
        if (!isHarmoniousGivenPair(c1, c2)) continue;
        return cand;
    }
    return pool.given2[randomInt(pool.given2.length)];
}

function pickFromPool(pool, excludeSet) {
    if (!pool.length) return '';
    for (let attempt = 0; attempt < 10; attempt++) {
        const cand = pool[randomInt(pool.length)];
        if (!excludeSet || !excludeSet.has(cand)) return cand;
    }
    return pool[randomInt(pool.length)];
}

function isNaturalEnglishCompound(root, suffix) {
    const rl = root.toLowerCase();
    if (rl === suffix || rl.includes(suffix) || suffix.includes(rl)) return false;
    if (rl[rl.length - 1] === suffix[0]) return false;
    if ((rl.endsWith('sh') || rl.endsWith('th')) && (suffix.startsWith('sh') || suffix.startsWith('th'))) return false;
    if (rl.endsWith('s') && (suffix.startsWith('sh') || suffix.startsWith('st') || suffix.startsWith('sw'))) return false;
    return true;
}

function rollEnglishSurname(excludeSet) {
    for (let attempt = 0; attempt < 12; attempt++) {
        let cand;
        if (randomInt(100) < 30) {
            for (let tries = 0; tries < 16; tries++) {
                const root = EN_SURNAME_ROOTS[randomInt(EN_SURNAME_ROOTS.length)];
                const suffix = EN_SURNAME_SUFFIXES[randomInt(EN_SURNAME_SUFFIXES.length)];
                if (isNaturalEnglishCompound(root, suffix)) {
                    cand = root + suffix;
                    break;
                }
            }
        }
        if (!cand) cand = POOLS.enSurname[randomInt(POOLS.enSurname.length)];
        if (!excludeSet || !excludeSet.has(cand)) return cand;
    }
    return pickFromPool(POOLS.enSurname, excludeSet);
}

// 한국어 풀네임 길이 가중치: 3글자 95% / 2글자(외자 이름) 3% / 4글자(복성+2음절 이름) 2%
function rollKrFullNameLength() {
    const r = randomInt(100);
    if (r < 95) return 3;
    if (r < 98) return 2;
    return 4;
}

function buildKoreanCandidate(pool) {
    if (pool.givenOnly) {
        if (pool.given1.length && randomInt(100) < 5) {
            return pool.given1[randomInt(pool.given1.length)];
        }
        return rollKoreanTwoSyllableGiven(pool);
    }
    const targetLen = rollKrFullNameLength();
    if (targetLen === 2 && pool.given1.length) {
        for (let i = 0; i < 12; i++) {
            const surname = pickKoreanSurname();
            const given = pool.given1[randomInt(pool.given1.length)];
            if (isHarmoniousSurnameAndGiven(surname, given)) return `${surname}${given}`;
        }
    }
    if (targetLen === 4 && pool.surnames2.length && pool.given2.length) {
        for (let i = 0; i < 12; i++) {
            const surname = pool.surnames2[randomInt(pool.surnames2.length)];
            const given = rollKoreanTwoSyllableGiven(pool);
            if (isHarmoniousSurnameAndGiven(surname, given)) return `${surname}${given}`;
        }
    }
    for (let i = 0; i < 12; i++) {
        const surname = pickKoreanSurname();
        const given = rollKoreanTwoSyllableGiven(pool);
        if (isHarmoniousSurnameAndGiven(surname, given)) return `${surname}${given}`;
    }
    return `${pickKoreanSurname()}${pool.given2[randomInt(pool.given2.length)]}`;
}

/**
 * 지정한 언어·카테고리로 랜덤 이름을 즉시 생성 (AI 호출 없음).
 * @param {'kr'|'en'} lang
 * @param {string} subMode
 * @param {string[]} recentList 최근 중복 회피용 목록
 */
function generateName(lang = _namingState.lang, subMode = _namingState.subMode, recentList = []) {
    const exclude = new Set(recentList);
    if (lang === 'kr') {
        const modeKey = normalizeSubMode('kr', subMode);
        const pool = KR_POOLS[modeKey] || KR_POOLS.modern_f;
        for (let attempt = 0; attempt < 16; attempt++) {
            const full = buildKoreanCandidate(pool);
            if (!exclude.has(full)) return full;
        }
        return buildKoreanCandidate(pool);
    }
    if (subMode === 'surname') return rollEnglishSurname(exclude);
    if (subMode === 'male') return pickFromPool(POOLS.enMale, exclude);
    return pickFromPool(POOLS.enFemale, exclude);
}

function normalizeSubMode(lang, subMode) {
    if (lang === 'kr') {
        if (subMode === 'female') return 'modern_f';
        if (subMode === 'male') return 'modern_m';
    } else if (lang === 'en') {
        if (typeof subMode === 'string' && subMode.endsWith('_f')) return 'female';
        if (typeof subMode === 'string' && subMode.endsWith('_m')) return 'male';
    }
    const valid = NAMING_MODES[lang]?.some(m => m.key === subMode);
    return valid ? subMode : NAMING_MODES[lang][0].key;
}

function openNamingPanel(forceOpen = false) {
    if (document.getElementById(PANEL_ID)) {
        closePanel(PANEL_ID);
        if (!forceOpen) return;
    }

    const panel = createPanel(PANEL_ID);
    const body = getPanelBody(panel);
    body.style.textAlign = 'center';

    const title = document.createElement('div');
    title.style.cssText = 'font-weight:600;margin-bottom:10px;display:flex;align-items:center;justify-content:center;font-size:13px;letter-spacing:-0.2px;';
    title.innerHTML = '<span><i class="fa-solid fa-signature" style="margin-right:6px;color:var(--SmartThemeQuoteColor, var(--ws-text2));"></i>랜덤 이름 생성기</span>';
    body.appendChild(title);

    // 대분류 탭: 한국어 이름 | 영어 이름
    const langTabs = document.createElement('div');
    langTabs.className = 'ws-naming-tabs';
    body.appendChild(langTabs);

    // 세부 카테고리 버튼 행
    const subTabs = document.createElement('div');
    subTabs.className = 'ws-naming-subtabs';
    body.appendChild(subTabs);

    // 생성기 영역 (결과 카드 + 생성 버튼 + 최근 생성 기록)
    const genView = document.createElement('div');
    body.appendChild(genView);

    // 결과 카드 (클릭 시 즉시 복사)
    const resultCard = document.createElement('div');
    resultCard.className = 'ws-naming-card';
    resultCard.title = '클릭하면 클립보드에 복사됩니다';

    const nameEl = document.createElement('div');
    nameEl.className = 'ws-naming-result';

    const hintEl = document.createElement('div');
    hintEl.className = 'ws-naming-hint';
    hintEl.textContent = '탭하여 복사';

    resultCard.appendChild(nameEl);
    resultCard.appendChild(hintEl);
    genView.appendChild(resultCard);

    // 주 액션 버튼 행: [생성]
    const actionRow = document.createElement('div');
    actionRow.style.cssText = 'display:flex;margin-top:10px;';

    const genBtn = document.createElement('button');
    genBtn.className = 'ws-btn ws-btn-accent ws-naming-gen-btn';
    genBtn.innerHTML = '<i class="fa-solid fa-feather-pointed" style="margin-right:6px;"></i>생성';

    actionRow.appendChild(genBtn);
    genView.appendChild(actionRow);

    // 최근 생성 기록 칩 영역
    const histSection = document.createElement('div');
    histSection.className = 'ws-naming-history';
    genView.appendChild(histSection);

    // 영어 애칭 양방향 검색 영역
    const nickWrap = document.createElement('div');
    nickWrap.className = 'ws-naming-nick-wrap';
    nickWrap.style.display = 'none';

    const nickSearchRow = document.createElement('div');
    nickSearchRow.className = 'ws-naming-nick-search';

    const nickInput = document.createElement('input');
    nickInput.type = 'text';
    nickInput.className = 'ws-input ws-naming-nick-input';
    nickInput.placeholder = '영문 이름 또는 애칭 양방향 검색';
    nickInput.autocomplete = 'off';
    nickInput.spellcheck = false;

    const nickClearBtn = document.createElement('button');
    nickClearBtn.type = 'button';
    nickClearBtn.className = 'ws-btn ws-naming-nick-clear';
    nickClearBtn.title = '검색어 지우기';
    nickClearBtn.setAttribute('aria-label', '검색어 지우기');
    nickClearBtn.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';

    nickSearchRow.appendChild(nickInput);
    nickSearchRow.appendChild(nickClearBtn);

    const nickResults = document.createElement('div');
    nickResults.className = 'ws-naming-nick-results ws-thin-scroll';

    nickWrap.appendChild(nickSearchRow);
    nickWrap.appendChild(nickResults);
    body.appendChild(nickWrap);

    function appendSexIcon(parent, sex) {
        if (sex !== 'f' && sex !== 'm') return;
        const icon = document.createElement('i');
        icon.className = sex === 'f' ? 'fa-solid fa-venus ws-naming-sex-f' : 'fa-solid fa-mars ws-naming-sex-m';
        icon.setAttribute('aria-hidden', 'true');
        parent.appendChild(icon);
    }

    let copyFeedbackTimer = null;
    function showCopiedFeedback() {
        if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
        hintEl.textContent = '복사됨 ✓';
        hintEl.classList.add('is-copied');
        copyFeedbackTimer = setTimeout(() => {
            hintEl.textContent = '탭하여 복사';
            hintEl.classList.remove('is-copied');
        }, 900);
    }

    function flashNamePop() {
        nameEl.classList.remove('is-popping');
        // 동일 프레임 재트리거를 위해 reflow 유도
        void nameEl.offsetWidth;
        nameEl.classList.add('is-popping');
    }

    function pushHistory(name) {
        if (!name) return;
        const filtered = _namingState.history.filter(n => n !== name);
        filtered.unshift(name);
        _namingState.history = filtered.slice(0, MAX_NAMING_HISTORY);
    }

    function renderResultOnly(animate = false) {
        nameEl.textContent = _namingState.currentName || '—';
        if (animate) flashNamePop();
        renderHistory();
    }

    function renderHistory() {
        histSection.innerHTML = '';
        const past = _namingState.history.slice(1);
        if (!past.length) return;
        const label = document.createElement('div');
        label.className = 'ws-naming-hist-label';

        const labelText = document.createElement('span');
        labelText.textContent = '방금 나온 이름';

        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'ws-naming-hist-clear';
        clearBtn.title = '방금 나온 이름 캐시 비우기';
        clearBtn.setAttribute('aria-label', '방금 나온 이름 캐시 비우기');
        clearBtn.innerHTML = '<i class="fa-solid fa-trash-can" aria-hidden="true"></i><span>비우기</span>';
        clearBtn.addEventListener('click', () => {
            _namingState.history = [];
            renderHistory();
        });

        label.appendChild(labelText);
        label.appendChild(clearBtn);
        histSection.appendChild(label);

        const chips = document.createElement('div');
        chips.className = 'ws-naming-chips';
        histSection.appendChild(chips);

        const canMeasure = chips.offsetWidth > 0;
        const itemsToRender = canMeasure ? past : past.slice(0, 20);
        const frag = document.createDocumentFragment();
        const appended = [];

        for (const item of itemsToRender) {
            const chip = document.createElement('button');
            chip.className = 'ws-btn ws-naming-chip';
            chip.textContent = item;
            chip.title = '클릭해 선택 및 복사';
            chip.addEventListener('click', async () => {
                _namingState.currentName = item;
                pushHistory(item);
                renderResultOnly(true);
                const ok = await copyText(item, false);
                if (ok) showCopiedFeedback();
            });
            frag.appendChild(chip);
            appended.push(chip);
        }
        chips.appendChild(frag);

        if (canMeasure) {
            const rowTops = [];
            let cutIndex = -1;
            for (let i = 0; i < appended.length; i++) {
                const top = appended[i].offsetTop;
                const lastTop = rowTops[rowTops.length - 1];
                if (rowTops.length === 0 || Math.abs(top - lastTop) > 4) {
                    rowTops.push(top);
                }
                if (rowTops.length > MAX_NAMING_HISTORY_LINES) {
                    cutIndex = i;
                    break;
                }
            }
            if (cutIndex >= 0) {
                for (let i = cutIndex; i < appended.length; i++) appended[i].remove();
            }
        }
    }

    function isNicknameMode() {
        return _namingState.lang === 'en' && _namingState.subMode === 'nickname';
    }

    function appendNickChipGroup(titleText, items, headerSex = '') {
        if (!items.length) return;
        const group = document.createElement('div');

        const header = document.createElement('div');
        header.className = 'ws-naming-nick-group-title';
        const headerText = document.createElement('span');
        headerText.textContent = titleText;
        header.appendChild(headerText);
        if (headerSex) {
            header.appendChild(document.createTextNode(' '));
            appendSexIcon(header, headerSex);
        }
        group.appendChild(header);

        const chips = document.createElement('div');
        chips.className = 'ws-naming-chips';
        const frag = document.createDocumentFragment();

        for (const item of items) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'ws-btn ws-naming-chip ws-naming-nick-chip';
            const label = document.createElement('span');
            label.textContent = item.name;
            chip.appendChild(label);
            if (item.sex) appendSexIcon(chip, item.sex);

            chip.title = `'${item.name}' 검색`;
            chip.addEventListener('click', () => {
                _namingState.nicknameQuery = item.name;
                renderNicknameResults();
                nickInput.focus();
            });
            frag.appendChild(chip);
        }

        chips.appendChild(frag);
        group.appendChild(chips);
        nickResults.appendChild(group);
    }

    function renderNicknameEmpty(messageLines) {
        const empty = document.createElement('div');
        empty.className = 'ws-naming-nick-empty';
        messageLines.forEach((line, idx) => {
            if (idx > 0) empty.appendChild(document.createElement('br'));
            empty.appendChild(document.createTextNode(line));
        });
        nickResults.appendChild(empty);
    }

    function renderNicknameResults() {
        if (nickInput.value !== _namingState.nicknameQuery) {
            nickInput.value = _namingState.nicknameQuery;
        }
        const res = lookupEnglishNicknames(_namingState.nicknameQuery);
        nickClearBtn.style.display = res.isEmpty ? 'none' : '';
        nickResults.innerHTML = '';

        if (res.isEmpty) {
            renderNicknameEmpty([
                '본명을 넣으면 애칭이, 애칭을 넣으면 본명이 나옵니다.',
                '영어 여자·남자 탭에서 바로 넘어오면 이름이 자동 입력됩니다.',
            ]);
            return;
        }

        if (res.asFull || res.asNick.length) {
            if (res.asFull) {
                appendNickChipGroup(
                    `${res.asFull.name}의 애칭 (본명 → 애칭)`,
                    res.asFull.items.map(name => ({ name, sex: '' })),
                    res.asFull.sex
                );
            }
            if (res.asNick.length) {
                appendNickChipGroup(
                    `${res.query}을(를) 애칭으로 쓰는 본명 (애칭 → 본명)`,
                    res.asNick
                );
            }
            return;
        }

        if (res.suggestions.length) {
            appendNickChipGroup('비슷한 이름 (클릭해 검색)', res.suggestions);
            return;
        }

        renderNicknameEmpty([
            `'${res.query}'에 등록된 영어 애칭 데이터가 없습니다.`,
            '다른 철자나 이름을 입력해 보세요.',
        ]);
    }

    function syncViewMode() {
        const nickMode = isNicknameMode();
        genView.style.display = nickMode ? 'none' : '';
        nickWrap.style.display = nickMode ? '' : 'none';
        if (nickMode) renderNicknameResults();
    }

    function rollNewName() {
        _namingState.subMode = normalizeSubMode(_namingState.lang, _namingState.subMode);
        const recent = [_namingState.currentName, ..._namingState.history].filter(Boolean);
        const next = generateName(_namingState.lang, _namingState.subMode, recent);
        _namingState.currentName = next;
        pushHistory(next);
        renderResultOnly(true);
    }

    function renderTabs() {
        _namingState.subMode = normalizeSubMode(_namingState.lang, _namingState.subMode);
        _namingState.lastSubMode[_namingState.lang] = _namingState.subMode;

        langTabs.innerHTML = '';
        [
            { key: 'kr', label: '한국어 이름' },
            { key: 'en', label: '영어 이름' },
        ].forEach(({ key, label }) => {
            const b = document.createElement('button');
            b.className = 'ws-btn' + (_namingState.lang === key ? ' ws-btn-accent' : '');
            b.textContent = label;
            b.addEventListener('click', () => {
                if (_namingState.lang === key) return;
                _namingState.lang = key;
                _namingState.subMode = normalizeSubMode(key, _namingState.lastSubMode[key]);
                renderTabs();
                syncViewMode();
                if (isNicknameMode()) {
                    requestAnimationFrame(() => { try { nickInput.focus(); } catch { } });
                } else {
                    rollNewName();
                }
            });
            langTabs.appendChild(b);
        });

        subTabs.innerHTML = '';
        subTabs.classList.toggle('is-kr', _namingState.lang === 'kr');
        NAMING_MODES[_namingState.lang].forEach(mode => {
            const b = document.createElement('button');
            b.className = 'ws-btn' + (_namingState.subMode === mode.key ? ' ws-btn-accent' : '');
            if (mode.sex) {
                const sp = document.createElement('span');
                sp.textContent = mode.short;
                b.appendChild(sp);
                appendSexIcon(b, mode.sex);
                b.title = mode.title;
                b.setAttribute('aria-label', mode.title);
            } else {
                b.textContent = mode.label;
                if (mode.title) b.title = mode.title;
            }
            b.addEventListener('click', () => {
                const prevMode = _namingState.subMode;
                const isAlreadyNick = prevMode === 'nickname' && mode.key === 'nickname';
                // 영어 여자·남자 탭에서 애칭 탭으로 이동 시 현재 영문 이름을 검색어로 자동 전달 (Family Name·한글 히스토리 제외)
                if (mode.key === 'nickname' && !isAlreadyNick && (prevMode === 'female' || prevMode === 'male') && /^[a-zA-Z\s'-]+$/.test(_namingState.currentName)) {
                    _namingState.nicknameQuery = _namingState.currentName;
                }
                _namingState.subMode = mode.key;
                _namingState.lastSubMode[_namingState.lang] = mode.key;
                renderTabs();
                syncViewMode();
                if (mode.key === 'nickname') {
                    if (!isAlreadyNick) {
                        requestAnimationFrame(() => { try { nickInput.focus(); } catch { } });
                    }
                } else {
                    rollNewName();
                }
            });
            subTabs.appendChild(b);
        });
    }

    async function copyCurrent() {
        if (!_namingState.currentName) return;
        const ok = await copyText(_namingState.currentName, false);
        if (ok) showCopiedFeedback();
    }

    resultCard.addEventListener('click', copyCurrent);
    genBtn.addEventListener('click', () => {
        rollNewName();
    });
    nickInput.addEventListener('input', () => {
        _namingState.nicknameQuery = nickInput.value;
        renderNicknameResults();
    });
    nickClearBtn.addEventListener('click', () => {
        _namingState.nicknameQuery = '';
        nickInput.value = '';
        renderNicknameResults();
        nickInput.focus();
    });

    renderTabs();
    syncViewMode();
    if (isNicknameMode()) {
        requestAnimationFrame(() => { try { nickInput.focus(); } catch { } });
    } else {
        if (!_namingState.currentName) rollNewName();
        else renderResultOnly(false);
        requestAnimationFrame(() => { try { genBtn.focus(); } catch { } });
    }
}

export function registerNamingCommands() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'naming',
        helpString: 'Open offline random name generator & English nickname lookup. Usage: /naming [kr|en]',
        unnamedArgumentList: [SlashCommandArgument.fromProps({ description: 'Language (kr or en, optional)', typeList: [ARGUMENT_TYPE.STRING], isRequired: false })],
        callback: (_a, value) => {
            const arg = String(value ?? '').trim().toLowerCase();
            let hasLangArg = false;
            if (arg === 'en' || arg === 'eng' || arg === 'english' || arg === '영어') {
                _namingState.lang = 'en';
                _namingState.subMode = normalizeSubMode('en', _namingState.lastSubMode.en || _namingState.subMode);
                _namingState.currentName = '';
                hasLangArg = true;
            } else if (arg === 'kr' || arg === 'ko' || arg === 'kor' || arg === 'korean' || arg === '한국어') {
                _namingState.lang = 'kr';
                _namingState.subMode = normalizeSubMode('kr', _namingState.lastSubMode.kr || _namingState.subMode);
                _namingState.currentName = '';
                hasLangArg = true;
            }
            openNamingPanel(hasLangArg);
            return '';
        },
    }));
}
