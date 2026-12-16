// HIS 院端权威数据源定义（医院、院区、科室、院内医生档案、医院业务规则与排班模板）
// 严格属于各接入医院 HIS 内部主数据，平台只能通过标准 HIS 接口查询和同步副本
const { formatDate, addDays } = require('./common');

// 18大临床专科标准科室库（真实诊疗范围、诊室楼层、擅长方向与简介素材）
const DEPT_LIBRARY = {
  DEPT_CARDIO: {
    name: '心血管内科',
    intro: '诊治高血压、冠心病、心律失常、心力衰竭及心肌病等心血管系统疾病。',
    floor: 3,
    specialties: [
      '高血压、冠心病介入治疗、心律失常、胸闷心悸',
      '心力衰竭、冠心病药物管理、难治性高血压精准降压、血脂异常',
      '房颤射频消融、起搏器程控随访、心血管慢病长期管理'
    ],
    bios: [
      '从事心血管临床工作二十余年，医学博士，擅长复杂冠心病与难治性高血压综合管理。',
      '心血管内科资深专家，注重个体化降压调脂及心血管危险因素全程干预。',
      '心血管内科骨干医师，在心律失常及心力衰竭规范化诊疗方面经验丰富。'
    ]
  },
  DEPT_GASTRO: {
    name: '消化内科',
    intro: '诊治急慢性胃炎、消化性溃疡、肝胆胰疾病、功能性胃肠病及消化内镜检查。',
    floor: 2,
    specialties: [
      '慢性胃炎、幽门螺杆菌感染、胃肠镜早癌筛查、反流性食管炎',
      '消化道息肉内镜微创切除、脂肪肝、慢性肠炎、肠易激综合征',
      '胃溃疡、十二指肠溃疡、肝功能异常、胆胰疾病内科诊治'
    ],
    bios: [
      '专注消化道早癌内镜微创诊治十余年，操作娴熟、临床细致耐心。',
      '消化内科骨干专家，擅长慢性胃肠疾病与肝胆代谢异常综合管理。',
      '消化内科临床医师，注重消化道肿瘤早期筛查及幽门螺杆菌规范根除。'
    ]
  },
  DEPT_RESP: {
    name: '呼吸内科',
    intro: '诊治哮喘、慢性支气管炎、慢阻肺、肺部结节、肺炎及呼吸道感染。',
    floor: 2,
    specialties: [
      '肺结节精准评估、支气管哮喘、慢性咳嗽、呼吸系统疑难病',
      '慢性阻塞性肺疾病、反复呼吸道感染、肺部阴影鉴别与戒烟门诊',
      '过敏性咳嗽、肺炎规范诊治、睡眠呼吸暂停与肺功能康复'
    ],
    bios: [
      '呼吸与危重症医学科带头人，在肺部小结节精准随访方面经验丰富。',
      '呼吸内科资深医师，擅长慢性气道疾病长期规范吸入治疗与随访。',
      '呼吸内科青年骨干，注重慢性咳嗽病因排查与个体化用药指导。'
    ]
  },
  DEPT_NEURO: {
    name: '神经内科',
    intro: '诊治偏头痛、头晕眩晕、失眠焦虑、脑血管病、帕金森病及周围神经病变。',
    floor: 3,
    specialties: [
      '偏头痛、失眠障碍、脑卒中一级与二级预防、前庭性眩晕',
      '帕金森病、脑供血不足、记忆力减退、老年认知障碍管理',
      '三叉神经痛、面神经炎、周围神经病变与睡眠节律调理'
    ],
    bios: [
      '神经内科资深专家，擅长脑血管病规范化防治及睡眠障碍综合干预。',
      '神经内科亚专业负责人，在头晕眩晕鉴别及退行性神经疾病管理领域口碑良好。',
      '神经内科临床骨干，注重头痛失眠患者的长期身心协同调理。'
    ]
  },
  DEPT_ENDO: {
    name: '内分泌科',
    intro: '诊治糖尿病、甲状腺结节、甲亢甲减、痛风高尿酸、骨质疏松与代谢综合征。',
    floor: 3,
    specialties: [
      '2型糖尿病综合管理、甲状腺结节评估、甲亢甲减、高尿酸痛风',
      '妊娠期糖尿病、胰岛素泵精细调糖、肥胖与多囊卵巢代谢干预',
      '骨质疏松症、桥本甲状腺炎、血脂与尿酸代谢紊乱长期随访'
    ],
    bios: [
      '深耕内分泌代谢疾病诊疗二十年，倡导营养运动与药物联合规范化管理。',
      '内分泌科副主任医师，擅长甲状腺疾病个体化评估与血糖精细控制。',
      '内分泌科临床医师，在痛风、高尿酸及体重管理门诊广受好评。'
    ]
  },
  DEPT_NEPHRO: {
    name: '肾内科',
    intro: '诊治慢性肾炎、蛋白尿血尿、糖尿病肾病、高血压肾损害及泌尿系感染。',
    floor: 3,
    specialties: [
      '蛋白尿血尿排查、慢性肾脏病一体化管理、糖尿病肾病',
      'IgA肾病、高尿酸肾损害、反复尿路感染及水肿鉴别诊治',
      '肾功能不全早期延缓干预、高血压肾病及透析前慢病随访'
    ],
    bios: [
      '肾脏内科资深专家，长期从事原发及继发性肾小球疾病精准诊疗。',
      '肾内科骨干医师，擅长慢性肾脏病营养处方及肾功能保护管理。',
      '肾内科主治医师，细致负责，擅长体检尿检异常早期评估。'
    ]
  },
  DEPT_DERM: {
    name: '皮肤科',
    intro: '诊治湿疹、痤疮、过敏性皮炎、荨麻疹、脱发、银屑病及皮肤激光美容。',
    floor: 4,
    specialties: [
      '特应性皮炎、顽固性湿疹、重度痤疮、慢性荨麻疹',
      '玫瑰痤疮、雄激素性脱发、银屑病生物制剂及敏感肌屏障修复',
      '带状疱疹、真菌性皮肤病、色素斑评估与激光医学美容'
    ],
    bios: [
      '省级皮肤科专业委员会委员，擅长过敏性及免疫相关性皮肤病诊治。',
      '皮肤科副主任医师，在痤疮综合管理与毛发疾病诊疗方面经验丰富。',
      '皮肤科临床医师，注重科学护肤宣教与皮肤镜精准无创诊断。'
    ]
  },
  DEPT_ORTHO: {
    name: '骨科',
    intro: '诊治颈腰椎病、半月板与韧带运动损伤、骨关节炎、关节置换及骨折康复。',
    floor: 1,
    specialties: [
      '脊柱微创手术、腰椎间盘突出、颈椎病、人工膝髋关节置换',
      '半月板损伤、肩袖撕裂、交叉韧带重建及关节镜微创治疗',
      '骨关节炎阶梯治疗、踝关节扭伤、腰肌劳损与术后功能康复'
    ],
    bios: [
      '骨科资深主任医师，擅长脊柱退行性疾病微创精准减压与快速康复。',
      '运动医学与关节镜外科专家，倡导阶梯化保守与微创结合治疗。',
      '骨科青年骨干，擅长职场颈肩腰腿痛评估与运动损伤防护。'
    ]
  },
  DEPT_SURG: {
    name: '普通外科',
    intro: '诊治甲状腺结节、乳腺疾病、胆囊结石、腹股沟疝、胃肠肿瘤及微创外科手术。',
    floor: 2,
    specialties: [
      '甲状腺结节微创消融与手术、乳腺结节评估、胆囊结石腹腔镜手术',
      '腹股沟疝微创修补、阑尾炎、胃肠道良恶性肿瘤微创诊疗',
      '肝胆胰常见外科疾病、体表肿物美容切除及围手术期快速康复'
    ],
    bios: [
      '普外科资深专家，二十余年腹腔镜微创手术经验，切口隐蔽恢复快。',
      '甲状腺乳腺外科骨干医师，注重超声精准评估与规范化随访。',
      '普通外科主治医师，擅长常见急腹症及微创日间手术管理。'
    ]
  },
  DEPT_URO: {
    name: '泌尿外科',
    intro: '诊治泌尿系结石、前列腺增生与前列腺炎、泌尿系感染及微创腔镜手术。',
    floor: 2,
    specialties: [
      '肾结石输尿管结石微创碎石、前列腺增生微创激光手术',
      '慢性前列腺炎规范诊治、泌尿系肿瘤早期筛查与腔镜治疗',
      '女性压力性尿失禁、反复泌尿道感染与男科健康咨询'
    ],
    bios: [
      '泌尿外科主任医师，擅长泌尿系结石与前列腺微创激光手术。',
      '泌尿外科副主任医师，在泌尿微创腔镜与慢病随访方面经验丰富。',
      '泌尿外科临床骨干，沟通细致，擅长泌尿系结石防复发指导。'
    ]
  },
  DEPT_OPHTH: {
    name: '眼科',
    intro: '诊治青少年近视防控、干眼症、白内障、青光眼、屈光矫正及眼底病变。',
    floor: 5,
    specialties: [
      '全飞秒近视矫正、高度近视眼底病变、白内障超声乳化、青光眼',
      '青少年近视防控、角膜塑形镜验配、重度干眼症及视疲劳诊疗',
      '糖尿病视网膜病变、黄斑病变、结膜炎及眼表常见疾病'
    ],
    bios: [
      '眼科微创手术专家，累计完成白内障及屈光矫正手术逾万例。',
      '眼科副主任医师，专注青少年近视综合防控与干眼个性化治疗。',
      '眼底病与眼表临床医师，操作轻柔精准，深受患者信赖。'
    ]
  },
  DEPT_ENT: {
    name: '耳鼻咽喉科',
    intro: '诊治过敏性鼻炎、慢性鼻窦炎、中耳炎、耳鸣耳聋、咽喉炎及睡眠打鼾。',
    floor: 4,
    specialties: [
      '过敏性鼻炎脱敏治疗、慢性鼻窦炎鼻内镜微创手术、鼻息肉',
      '突发性耳聋耳鸣、分泌性中耳炎、嗓音疾病与声带息肉',
      '小儿腺样体扁桃体肥大、慢性咽喉炎与阻塞性睡眠打鼾'
    ],
    bios: [
      '耳鼻咽喉头颈外科带头人，擅长鼻内镜微创外科与过敏性疾病管理。',
      '耳鼻咽喉科骨干医师，注重儿童及成人鼻炎个体化阶梯治疗。',
      '耳鼻喉科主治医师，擅长耳鸣听力评估与咽喉微创诊疗。'
    ]
  },
  DEPT_DENTAL: {
    name: '口腔科',
    intro: '开展阻生智齿微创拔除、牙周病系统治疗、根管治疗、种植修复与正畸咨询。',
    floor: 2,
    specialties: [
      '复杂阻生智齿微创无痛拔除、口腔种植修复、前牙美学修复',
      '牙周炎系统维护、显微根管治疗、龋齿微创充填与牙体保护',
      '青少年及成人隐形正畸、颞下颌关节紊乱及儿童防龋管理'
    ],
    bios: [
      '口腔医学中心资深专家，提倡舒适化无痛微创齿科操作理念。',
      '口腔科副主任医师，在隐形正畸及牙周系统维护领域经验丰富。',
      '口腔医学硕士，细致温和，擅长复杂根管与智齿微创处理。'
    ]
  },
  DEPT_OBGYN: {
    name: '妇产科',
    intro: '开展围产期产检、高危妊娠管理、妇科微创手术、内分泌调理及盆底康复。',
    floor: 3,
    specialties: [
      '围产期规范保健、高危妊娠管理、舒适分娩指导与产后康复',
      '宫腔镜腹腔镜微创手术、子宫肌瘤卵巢囊肿、多囊卵巢综合征',
      '月经失调、妇科炎症规范诊疗、宫颈病变筛查与更年期管理'
    ],
    bios: [
      '妇产科主任医师，深耕围产保健与微创妇科手术二十余年。',
      '妇产科副主任医师，擅长妊娠期营养干预及女性内分泌调理。',
      '妇产科骨干医师，耐心细致，注重女性全生命周期健康管理。'
    ]
  },
  DEPT_PED: {
    name: '儿科',
    intro: '诊治儿童发热咳嗽、呼吸道与消化道常见病、生长发育评估及过敏体质调理。',
    floor: 1,
    specialties: [
      '儿童发热惊厥、反复呼吸道感染、矮小症与性早熟生长发育评估',
      '小儿过敏性咳嗽、婴幼儿消化不良、食物过敏与营养喂养指导',
      '新生儿随访、儿童常见出疹性疾病及循证安全用药指导'
    ],
    bios: [
      '儿科主任医师，从事儿童临床与生长发育研究十余年，亲和力强。',
      '儿科副主任医师，擅长儿童呼吸道与过敏体质规范化长期管理。',
      '儿科骨干医师，注重循证用药与家长日常护理科普沟通。'
    ]
  },
  DEPT_PED_RESP: {
    name: '小儿呼吸科',
    intro: '专攻小儿支原体肺炎、儿童哮喘规范雾化管理、慢性咳嗽及腺样体肥大。',
    floor: 3,
    specialties: [
      '小儿支原体肺炎、儿童哮喘阶梯控制、慢性咳嗽与肺功能评估',
      '婴幼儿喘息、反复支气管炎、腺样体肥大保守及联合干预'
    ],
    bios: [
      '小儿呼吸科骨干专家，擅长儿童哮喘规范雾化及气道过敏管理。',
      '小儿呼吸专科医师，经验丰富，善于安抚患儿与耐心解答家长疑问。'
    ]
  },
  DEPT_PED_GASTRO: {
    name: '小儿消化科',
    intro: '诊治儿童腹痛腹泻、牛奶蛋白过敏、功能性便秘、挑食厌食及营养不良。',
    floor: 2,
    specialties: [
      '儿童慢性腹痛、婴幼儿牛奶蛋白过敏、腹泻及肠道微生态调理',
      '儿童功能性便秘、幽门螺杆菌评估与生长落后营养干预'
    ],
    bios: [
      '小儿消化专科副主任医师，擅长儿童胃肠过敏与营养膳食综合管理。',
      '小儿消化主治医师，临床细致，深受患儿家庭好评。'
    ]
  },
  DEPT_PED_CARE: {
    name: '儿童保健科',
    intro: '提供儿童生长发育监测、骨龄评估、科学喂养、语言发育筛查及疫苗咨询。',
    floor: 1,
    specialties: [
      '身高体重生长曲线监测、骨龄评估、语言与运动发育早期筛查',
      '婴幼儿辅食喂养指导、维生素D与微量元素评估、入园体检咨询'
    ],
    bios: [
      '儿童保健科资深专家，专注0-14岁儿童体格与神经心理发育评估。',
      '儿童保健科主治医师，擅长科学喂养指导与早期潜能发育干预。'
    ]
  },
  DEPT_TCM: {
    name: '中医科',
    intro: '开展中医内科辨证调理、脾胃调护、失眠亚健康调理、针灸推拿与治未病。',
    floor: 4,
    specialties: [
      '中医脾胃调理、失眠焦虑中药干预、慢性疲劳与体质辨识',
      '针灸理疗治疗颈肩腰腿痛、月经不调中医调理与术后康复扶正',
      '冬病夏治三伏贴、慢性咳嗽哮喘中医巩固及亚健康综合调护'
    ],
    bios: [
      '浙江省名中医传承骨干，擅长中西医结合调理慢病与脾胃失眠。',
      '中医科副主任医师，精于针药并用治疗痛症及妇科亚健康问题。',
      '中医科主治医师，辨证细腻，注重生活节律与食疗配合指导。'
    ]
  },
  DEPT_REHAB: {
    name: '康复医学科',
    intro: '开展脑卒中后神经康复、骨科术后功能康复、运动损伤理疗及慢性疼痛管理。',
    floor: 1,
    specialties: [
      '脑卒中后偏瘫言语康复、骨科术后关节活动度精准康复训练',
      '颈肩腰腿痛物理因子治疗、脊柱侧弯体态矫正与运动损伤康复'
    ],
    bios: [
      '康复医学科主任医师，擅长神经与肌骨系统精准康复方案制定。',
      '康复医学科骨干医师，注重现代运动疗法与疼痛无创干预结合。'
    ]
  },
  DEPT_GP: {
    name: '全科医学科',
    intro: '提供常见病综合诊疗、多病共存慢病管理、体检报告深度解读及疫苗咨询。',
    floor: 1,
    specialties: [
      '常见病综合诊疗、高血压糖尿病慢病随访、体检异常指标解读',
      '未分化症状初筛分诊、家庭健康管理、成人及国际疫苗接种咨询'
    ],
    bios: [
      '全科医学科资深专家，擅长多病共存患者个体化用药整合与长期随访。',
      '双语全科副主任医师，具备丰富的综合医院与家庭医生执业经验。'
    ]
  }
};

// 260+ 真实自然、无重复的中文医生姓名池（不含已手动定义的43位初始专家）
const DOCTOR_NAME_POOL = [
  '林致远', '周明轩', '陈思源', '王景行', '张子墨', '李承泽', '刘嘉禾', '赵启明', '孙逸凡', '杨景川',
  '吴翰林', '黄博远', '徐沛然', '朱文轩', '胡俊熙', '郭润泽', '何泽宇', '高明达', '罗景深', '郑清扬',
  '梁思远', '谢云舟', '宋明修', '唐景行', '许安澜', '韩知行', '冯景澄', '邓子安', '曹明轩', '彭浩宇',
  '曾嘉佑', '肖文博', '田润清', '董思齐', '袁景明', '潘致诚', '于浩然', '蒋承志', '蔡明远', '余景舒',
  '杜知远', '叶明川', '程子谦', '苏景辰', '魏书恒', '吕明远', '丁知行', '任浩然', '沈清和', '姚明轩',
  '卢景行', '姜承宇', '崔文轩', '钟明远', '谭思哲', '陆景明', '汪浩然', '范子墨', '金明轩', '石景川',
  '廖承泽', '贾明远', '夏清扬', '韦景行', '付思源', '方知远', '白明川', '邹浩宇', '孟景明', '熊承志',
  '秦思远', '邱明轩', '江景澄', '尹浩然', '薛知行', '闫明远', '段景行', '雷承泽', '侯思齐', '龙明川',
  '史景明', '陶浩然', '黎知远', '贺明轩', '顾景川', '毛承志', '郝思源', '龚明远', '邵景行', '万浩宇',
  '林语嫣', '周清婉', '陈若琳', '王舒雅', '张静姝', '李婉清', '刘思涵', '赵诗涵', '孙雨桐', '杨梦瑶',
  '吴清欢', '黄若溪', '徐欣怡', '朱婉宁', '胡嘉欣', '郭思琪', '何语桐', '高舒宁', '罗清妍', '郑安琪',
  '梁静怡', '谢若曦', '宋婉茹', '唐思颖', '许嘉雯', '韩清雅', '冯雨欣', '邓舒婷', '曹婉清', '彭思语',
  '曾若宁', '肖诗琪', '田静娴', '董欣然', '袁清荷', '潘语汐', '于舒瑶', '蒋婉晴', '蔡思彤', '余若琳',
  '杜静怡', '叶清欢', '程欣妍', '苏舒雅', '魏婉宁', '吕思涵', '丁若溪', '任诗涵', '沈嘉怡', '姚清妍',
  '卢雨桐', '姜舒宁', '崔婉茹', '钟思琪', '谭若曦', '陆静姝', '汪欣怡', '范清雅', '金语桐', '石舒婷',
  '廖婉清', '贾思颖', '夏若宁', '韦诗琪', '付静娴', '方欣然', '白清荷', '邹语汐', '孟舒瑶', '熊婉晴',
  '秦思彤', '邱若琳', '江静怡', '尹清欢', '薛欣妍', '闫舒雅', '段婉宁', '雷思涵', '侯若溪', '龙诗涵',
  '史嘉怡', '陶清妍', '黎雨桐', '贺舒宁', '顾婉茹', '毛思琪', '郝若曦', '龚静姝', '邵欣怡', '万清雅',
  '钱明辉', '严舒畅', '施文斌', '莫子昂', '洪若兰', '祝明哲', '章清源', '鲁思敏', '倪景浩', '汤婉秋',
  '滕浩轩', '殷静雯', '罗子涵', '毕明诚', '郝婉君', '邬景然', '安思远', '常清露', '乐明辉', '于若冰',
  '时景川', '傅思琪', '皮明远', '卞静怡', '齐浩然', '康婉清', '伍景明', '余思远', '元清妍', '卜浩宇',
  '顾明川', '孟若曦', '平景行', '黄思齐', '穆婉宁', '萧承泽', '尹清雅', '姚景舒', '邵思涵', '湛明轩'
];

// 错峰排班模式：每个科室的 2~3 位医生采用互补排班日，确保14天每天该科室均有号源
const STAGGER_PATTERNS = [
  { daysMod: [0, 2, 4, 6], slots: ['AM', 'PM'], halfOnly: 'AM' }, // 周一/三/五/日 上午 + 部分下午
  { daysMod: [1, 3, 5, 6], slots: ['AM', 'PM'], halfOnly: 'PM' },
  { daysMod: [0, 1, 3, 5], slots: ['AM', 'PM'], halfOnly: 'AM' },
  { daysMod: [0, 2, 4, 5], slots: ['AM', 'PM'], halfOnly: 'PM' }
];

function buildMockHisMasterData() {
  const nowIso = new Date().toISOString();
  const today = formatDate(new Date());

  // 15家医院基础配置（覆盖浙江省全部11个地级市，22个院区）
  const hospitalConfigs = [
    // ==================== 1. 浙江大学医学院附属第一医院（杭州市） ====================
    {
      hospital_id: 'HOSP_ZJ_ZY1',
      codePrefix: 'ZY1',
      hospital: {
        hospital_id: 'HOSP_ZJ_ZY1',
        hospital_name: '浙江大学医学院附属第一医院',
        hospital_level: '三级甲等',
        introduction: '浙江省综合实力领先的三级甲等公立医院，传染病诊治、器官移植、心血管、消化内科、内分泌及骨科享誉全国。本院支持线上预付锁号，挂号确认后生成电子就诊凭证。',
        contact_phone: '0571-87236666',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_ZJ_ZY1', campus_id: 'CAMP_QC', campus_name: '庆春院区', address: '浙江省杭州市上城区庆春路79号', longitude: 120.181523, latitude: 30.258491, province: '浙江省', city: '杭州市', district: '上城区' },
        { hospital_id: 'HOSP_ZJ_ZY1', campus_id: 'CAMP_YH', campus_name: '总部一期（余杭院区）', address: '浙江省杭州市余杭区文一西路1367号', longitude: 120.003125, latitude: 30.278942, province: '浙江省', city: '杭州市', district: '余杭区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_QC', dept_id: 'DEPT_CARDIO', count: 3 },
        { campus_id: 'CAMP_QC', dept_id: 'DEPT_GASTRO', count: 3 },
        { campus_id: 'CAMP_QC', dept_id: 'DEPT_DERM', count: 2 },
        { campus_id: 'CAMP_QC', dept_id: 'DEPT_ENDO', count: 2 },
        { campus_id: 'CAMP_QC', dept_id: 'DEPT_NEPHRO', count: 2 },
        { campus_id: 'CAMP_QC', dept_id: 'DEPT_TCM', count: 2 },
        { campus_id: 'CAMP_YH', dept_id: 'DEPT_RESP', count: 3 },
        { campus_id: 'CAMP_YH', dept_id: 'DEPT_ORTHO', count: 3 },
        { campus_id: 'CAMP_YH', dept_id: 'DEPT_SURG', count: 2 },
        { campus_id: 'CAMP_YH', dept_id: 'DEPT_URO', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_CARDIO', campus_id: 'CAMP_QC', code: 'ZY1_D001', lic: 'LIC_ZJ_110330100001', name: '陈明远', title: '主任医师', fee: 50 },
        { dept_id: 'DEPT_CARDIO', campus_id: 'CAMP_QC', code: 'ZY1_D011', lic: 'LIC_ZJ_110330100011', name: '陆嘉诚', title: '副主任医师', fee: 30 },
        { dept_id: 'DEPT_GASTRO', campus_id: 'CAMP_QC', code: 'ZY1_D002', lic: 'LIC_ZJ_110330100002', name: '林静怡', title: '副主任医师', fee: 30 },
        { dept_id: 'DEPT_DERM', campus_id: 'CAMP_QC', code: 'ZY1_D003', lic: 'LIC_ZJ_110330100003', name: '周凯文', title: '主任医师', fee: 50 },
        { dept_id: 'DEPT_ENDO', campus_id: 'CAMP_QC', code: 'ZY1_D012', lic: 'LIC_ZJ_110330100012', name: '苏婉清', title: '主任医师', fee: 50 },
        { dept_id: 'DEPT_RESP', campus_id: 'CAMP_YH', code: 'ZY1_D004', lic: 'LIC_ZJ_110330100004', name: '许志强', title: '主任医师', fee: 50 },
        { dept_id: 'DEPT_ORTHO', campus_id: 'CAMP_YH', code: 'ZY1_D005', lic: 'LIC_ZJ_110330100005', name: '宋建军', title: '副主任医师', fee: 30 },
        { dept_id: 'DEPT_ORTHO', campus_id: 'CAMP_YH', code: 'ZY1_D013', lic: 'LIC_ZJ_110330100013', name: '韩哲宇', title: '主治医师', fee: 20 }
      ],
      feeTier: { '主任医师': 50, '副主任医师': 30, '主治医师': 20 },
      need_prepay: true,
      booking_rule: {
        rule_id: 9001, hospital_id: 'HOSP_ZJ_ZY1', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；需预付挂号费并在15分钟内完成支付；同就诊人同排班限约1次；180天内爽约超过3次将限制本院线上预约30天。',
        payment_timeout_minutes: 15, cancel_rule_type: 'before_start', cancel_lead_minutes: 120,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '就诊开始前2小时以上取消退号，经医院确认退号后按原路径全额退款。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: '恶意占号或倒卖号源经核实后可直接限制账户或就诊人预约。'
      }
    },

    // ==================== 2. 浙江省人民医院（杭州市） ====================
    {
      hospital_id: 'HOSP_ZJ_RM',
      codePrefix: 'RM',
      hospital: {
        hospital_id: 'HOSP_ZJ_RM',
        hospital_name: '浙江省人民医院',
        hospital_level: '三级甲等',
        introduction: '浙江省卫生健康委直属大型综合性三级甲等公立医院，神经内科、眼科、耳鼻咽喉科、康复医学科及微创外科特色鲜明。本院实行先预约后到院缴费（免预付），支持就诊日零点前免费取消。',
        contact_phone: '0571-85893888',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_ZJ_RM', campus_id: 'CAMP_ZH', campus_name: '朝晖院区', address: '浙江省杭州市拱墅区上塘路158号', longitude: 120.167821, latitude: 30.281045, province: '浙江省', city: '杭州市', district: '拱墅区' },
        { hospital_id: 'HOSP_ZJ_RM', campus_id: 'CAMP_WJS', campus_name: '望江山院区', address: '浙江省杭州市西湖区双浦镇望江山路1号', longitude: 120.095412, latitude: 30.148920, province: '浙江省', city: '杭州市', district: '西湖区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_ZH', dept_id: 'DEPT_NEURO', count: 3 },
        { campus_id: 'CAMP_ZH', dept_id: 'DEPT_OPHTH', count: 3 },
        { campus_id: 'CAMP_ZH', dept_id: 'DEPT_ENT', count: 2 },
        { campus_id: 'CAMP_ZH', dept_id: 'DEPT_CARDIO', count: 2 },
        { campus_id: 'CAMP_ZH', dept_id: 'DEPT_GASTRO', count: 2 },
        { campus_id: 'CAMP_ZH', dept_id: 'DEPT_DERM', count: 2 },
        { campus_id: 'CAMP_ZH', dept_id: 'DEPT_DENTAL', count: 2 },
        { campus_id: 'CAMP_WJS', dept_id: 'DEPT_REHAB', count: 2 },
        { campus_id: 'CAMP_WJS', dept_id: 'DEPT_TCM', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_NEURO', campus_id: 'CAMP_ZH', code: 'RM_D006', lic: 'LIC_ZJ_110330100006', name: '吴佩珊', title: '主任医师', fee: 40 },
        { dept_id: 'DEPT_NEURO', campus_id: 'CAMP_ZH', code: 'RM_D014', lic: 'LIC_ZJ_110330100014', name: '方明辉', title: '副主任医师', fee: 25 },
        { dept_id: 'DEPT_OPHTH', campus_id: 'CAMP_ZH', code: 'RM_D007', lic: 'LIC_ZJ_110330100007', name: '郑浩然', title: '副主任医师', fee: 25 },
        { dept_id: 'DEPT_ENT', campus_id: 'CAMP_ZH', code: 'RM_D008', lic: 'LIC_ZJ_110330100008', name: '何晓琳', title: '主治医师', fee: 18 },
        { dept_id: 'DEPT_REHAB', campus_id: 'CAMP_WJS', code: 'RM_D015', lic: 'LIC_ZJ_110330100015', name: '叶知秋', title: '主任医师', fee: 40 }
      ],
      feeTier: { '主任医师': 40, '副主任医师': 25, '主治医师': 18 },
      need_prepay: false,
      booking_rule: {
        rule_id: 9002, hospital_id: 'HOSP_ZJ_RM', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；免线上预付，直接由医院确认挂号，就诊当日请提前30分钟到院取号缴费；就诊日零点前可免费取消。',
        payment_timeout_minutes: 0, cancel_rule_type: 'visit_day_start', cancel_lead_minutes: 0,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '本院预约免在线预付，取消成功即无需退款。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 3. 浙江大学医学院附属第二医院（杭州市） ====================
    {
      hospital_id: 'HOSP_ZJ_ZY2',
      codePrefix: 'ZY2',
      hospital: {
        hospital_id: 'HOSP_ZJ_ZY2',
        hospital_name: '浙江大学医学院附属第二医院',
        hospital_level: '三级甲等',
        introduction: '百年名院，心血管介入、眼科中心、骨科、普通外科及神经内科位居全国前列，推行精准微创诊疗与全程数字化就医服务。本院需线上预付挂号费，就诊前2小时可全额取消退号。',
        contact_phone: '0571-87783777',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_ZJ_ZY2', campus_id: 'CAMP_JFL', campus_name: '解放路院区', address: '浙江省杭州市上城区解放路88号', longitude: 120.176934, latitude: 30.251208, province: '浙江省', city: '杭州市', district: '上城区' },
        { hospital_id: 'HOSP_ZJ_ZY2', campus_id: 'CAMP_BJ', campus_name: '滨江院区', address: '浙江省杭州市滨江区江虹路1511号', longitude: 120.194510, latitude: 30.193245, province: '浙江省', city: '杭州市', district: '滨江区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_JFL', dept_id: 'DEPT_CARDIO', count: 3 },
        { campus_id: 'CAMP_JFL', dept_id: 'DEPT_OPHTH', count: 3 },
        { campus_id: 'CAMP_JFL', dept_id: 'DEPT_NEURO', count: 2 },
        { campus_id: 'CAMP_JFL', dept_id: 'DEPT_DERM', count: 2 },
        { campus_id: 'CAMP_JFL', dept_id: 'DEPT_DENTAL', count: 2 },
        { campus_id: 'CAMP_BJ', dept_id: 'DEPT_ORTHO', count: 3 },
        { campus_id: 'CAMP_BJ', dept_id: 'DEPT_SURG', count: 2 },
        { campus_id: 'CAMP_BJ', dept_id: 'DEPT_RESP', count: 2 },
        { campus_id: 'CAMP_BJ', dept_id: 'DEPT_ENDO', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_CARDIO', campus_id: 'CAMP_JFL', code: 'ZY2_D017', lic: 'LIC_ZJ_110330100017', name: '徐致远', title: '主任医师', fee: 60 },
        { dept_id: 'DEPT_OPHTH', campus_id: 'CAMP_JFL', code: 'ZY2_D018', lic: 'LIC_ZJ_110330100018', name: '唐诗韵', title: '主任医师', fee: 50 },
        { dept_id: 'DEPT_ORTHO', campus_id: 'CAMP_BJ', code: 'ZY2_D019', lic: 'LIC_ZJ_110330100019', name: '魏国栋', title: '主任医师', fee: 50 },
        { dept_id: 'DEPT_SURG', campus_id: 'CAMP_BJ', code: 'ZY2_D020', lic: 'LIC_ZJ_110330100020', name: '谢思敏', title: '副主任医师', fee: 35 }
      ],
      feeTier: { '主任医师': 50, '副主任医师': 35, '主治医师': 20 },
      need_prepay: true,
      booking_rule: {
        rule_id: 9004, hospital_id: 'HOSP_ZJ_ZY2', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；需预付挂号费并在15分钟内完成支付；就诊前2小时以上可在线取消并原路全额退款。',
        payment_timeout_minutes: 15, cancel_rule_type: 'before_start', cancel_lead_minutes: 120,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '就诊开始前2小时以上取消退号，医院确认退号后按原路径全额退回。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 4. 浙江大学医学院附属儿童医院（杭州市） ====================
    {
      hospital_id: 'HOSP_ZJ_ET',
      codePrefix: 'ET',
      hospital: {
        hospital_id: 'HOSP_ZJ_ET',
        hospital_name: '浙江大学医学院附属儿童医院',
        hospital_level: '三级甲等',
        introduction: '国家儿童健康与疾病临床医学研究中心，专注0-18岁儿童全周期医疗保健，在儿科呼吸、消化、皮肤、眼科及生长发育内分泌领域享有盛誉。本院免线上预付，支持到院取号缴费。',
        contact_phone: '0571-87061007',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_ZJ_ET', campus_id: 'CAMP_ET_BJ', campus_name: '滨江院区', address: '浙江省杭州市滨江区滨盛路3333号', longitude: 120.189231, latitude: 30.183512, province: '浙江省', city: '杭州市', district: '滨江区' },
        { hospital_id: 'HOSP_ZJ_ET', campus_id: 'CAMP_ET_HB', campus_name: '湖滨院区', address: '浙江省杭州市拱墅区竹竿巷57号', longitude: 120.163102, latitude: 30.264890, province: '浙江省', city: '杭州市', district: '拱墅区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_ET_BJ', dept_id: 'DEPT_PED', count: 3 },
        { campus_id: 'CAMP_ET_BJ', dept_id: 'DEPT_PED_RESP', count: 2 },
        { campus_id: 'CAMP_ET_BJ', dept_id: 'DEPT_PED_GASTRO', count: 2 },
        { campus_id: 'CAMP_ET_BJ', dept_id: 'DEPT_DERM', count: 2 },
        { campus_id: 'CAMP_ET_BJ', dept_id: 'DEPT_OPHTH', count: 2 },
        { campus_id: 'CAMP_ET_HB', dept_id: 'DEPT_PED', dept_override_id: 'DEPT_PED_HB', count: 2 },
        { campus_id: 'CAMP_ET_HB', dept_id: 'DEPT_PED_CARE', count: 2 },
        { campus_id: 'CAMP_ET_HB', dept_id: 'DEPT_ENT', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_PED', campus_id: 'CAMP_ET_BJ', code: 'ET_D021', lic: 'LIC_ZJ_110330100021', name: '程子昂', title: '主任医师', fee: 45 },
        { dept_id: 'DEPT_PED_RESP', campus_id: 'CAMP_ET_BJ', code: 'ET_D022', lic: 'LIC_ZJ_110330100022', name: '高语桐', title: '副主任医师', fee: 30 },
        { dept_id: 'DEPT_PED_HB', campus_id: 'CAMP_ET_HB', code: 'ET_D009', lic: 'LIC_ZJ_110330100009', name: '沈佳妮', title: '副主任医师', fee: 30 }
      ],
      feeTier: { '主任医师': 45, '副主任医师': 30, '主治医师': 20 },
      need_prepay: false,
      booking_rule: {
        rule_id: 9005, hospital_id: 'HOSP_ZJ_ET', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；免线上预付，就诊当日凭电子凭证到院取号缴费；就诊开始前1小时可免费取消。',
        payment_timeout_minutes: 0, cancel_rule_type: 'before_start', cancel_lead_minutes: 60,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '本院预约免在线预付，取消成功即无需退款。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 5. 宁波大学附属第一医院（宁波市） ====================
    {
      hospital_id: 'HOSP_NB_DY',
      codePrefix: 'NB',
      hospital: {
        hospital_id: 'HOSP_NB_DY',
        hospital_name: '宁波大学附属第一医院',
        hospital_level: '三级甲等',
        introduction: '浙东区域大型三级甲等综合公立医院，消化内科、呼吸内科、心血管内科、骨科及口腔医学中心实力雄厚，服务覆盖宁波全域。本院支持线上预付锁号，就诊前2小时可全额退款。',
        contact_phone: '0574-87085588',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_NB_DY', campus_id: 'CAMP_YH_NB', campus_name: '月湖院区', address: '浙江省宁波市海曙区柳汀街59号', longitude: 121.544612, latitude: 29.869104, province: '浙江省', city: '宁波市', district: '海曙区' },
        { hospital_id: 'HOSP_NB_DY', campus_id: 'CAMP_FQ', campus_name: '方桥院区', address: '浙江省宁波市奉化区机场南路1601号', longitude: 121.462890, latitude: 29.749512, province: '浙江省', city: '宁波市', district: '奉化区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_YH_NB', dept_id: 'DEPT_GASTRO', count: 2 },
        { campus_id: 'CAMP_YH_NB', dept_id: 'DEPT_CARDIO', count: 2 },
        { campus_id: 'CAMP_YH_NB', dept_id: 'DEPT_DENTAL', count: 2 },
        { campus_id: 'CAMP_YH_NB', dept_id: 'DEPT_DERM', count: 2 },
        { campus_id: 'CAMP_YH_NB', dept_id: 'DEPT_OPHTH', count: 2 },
        { campus_id: 'CAMP_FQ', dept_id: 'DEPT_RESP', count: 2 },
        { campus_id: 'CAMP_FQ', dept_id: 'DEPT_ORTHO', count: 2 },
        { campus_id: 'CAMP_FQ', dept_id: 'DEPT_OBGYN', count: 2 },
        { campus_id: 'CAMP_FQ', dept_id: 'DEPT_ENDO', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_GASTRO', campus_id: 'CAMP_YH_NB', code: 'NB_D023', lic: 'LIC_ZJ_110330100023', name: '梁振宇', title: '主任医师', fee: 40 },
        { dept_id: 'DEPT_RESP', campus_id: 'CAMP_FQ', code: 'NB_D024', lic: 'LIC_ZJ_110330100024', name: '潘梦琪', title: '副主任医师', fee: 30 },
        { dept_id: 'DEPT_DENTAL', campus_id: 'CAMP_YH_NB', code: 'NB_D025', lic: 'LIC_ZJ_110330100025', name: '蒋书航', title: '主治医师', fee: 20 }
      ],
      feeTier: { '主任医师': 40, '副主任医师': 30, '主治医师': 20 },
      need_prepay: true,
      booking_rule: {
        rule_id: 9006, hospital_id: 'HOSP_NB_DY', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；需预付挂号费并在15分钟内完成支付；就诊前2小时以上可免费取消并原路全额退款。',
        payment_timeout_minutes: 15, cancel_rule_type: 'before_start', cancel_lead_minutes: 120,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '就诊开始前2小时以上取消退号，经医院确认退号后按原路径全额退款。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 6. 温州医科大学附属第一医院（温州市） ====================
    {
      hospital_id: 'HOSP_WZ_FY1',
      codePrefix: 'WZ',
      hospital: {
        hospital_id: 'HOSP_WZ_FY1',
        hospital_name: '温州医科大学附属第一医院',
        hospital_level: '三级甲等',
        introduction: '浙南闽北区域医疗中心，以智慧医院流程闻名全国，眼视光、妇产科、心血管、消化与皮肤免疫诊疗水平领先。本院免线上预付，支持直接确认挂号后到院缴费。',
        contact_phone: '0577-55578888',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_WZ_FY1', campus_id: 'CAMP_NBX', campus_name: '南白象院区', address: '浙江省温州市瓯海区南白象街道上蔡村', longitude: 120.703418, latitude: 27.930125, province: '浙江省', city: '温州市', district: '瓯海区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_NBX', dept_id: 'DEPT_OPHTH', count: 3 },
        { campus_id: 'CAMP_NBX', dept_id: 'DEPT_OBGYN', count: 2 },
        { campus_id: 'CAMP_NBX', dept_id: 'DEPT_DERM', count: 2 },
        { campus_id: 'CAMP_NBX', dept_id: 'DEPT_CARDIO', count: 2 },
        { campus_id: 'CAMP_NBX', dept_id: 'DEPT_GASTRO', count: 2 },
        { campus_id: 'CAMP_NBX', dept_id: 'DEPT_ORTHO', count: 2 },
        { campus_id: 'CAMP_NBX', dept_id: 'DEPT_NEURO', count: 2 },
        { campus_id: 'CAMP_NBX', dept_id: 'DEPT_PED', count: 2 },
        { campus_id: 'CAMP_NBX', dept_id: 'DEPT_ENT', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_OPHTH', campus_id: 'CAMP_NBX', code: 'WZ_D007', lic: 'LIC_ZJ_110330100007', name: '郑浩然', title: '副主任医师', fee: 25 },
        { dept_id: 'DEPT_OBGYN', campus_id: 'CAMP_NBX', code: 'WZ_D026', lic: 'LIC_ZJ_110330100026', name: '卢锦程', title: '主任医师', fee: 40 },
        { dept_id: 'DEPT_DERM', campus_id: 'CAMP_NBX', code: 'WZ_D027', lic: 'LIC_ZJ_110330100027', name: '傅安宁', title: '副主任医师', fee: 30 }
      ],
      feeTier: { '主任医师': 40, '副主任医师': 28, '主治医师': 18 },
      need_prepay: false,
      booking_rule: {
        rule_id: 9007, hospital_id: 'HOSP_WZ_FY1', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；免线上预付，医院确认挂号后请于就诊当日到院取号缴费；就诊前2小时可免费取消。',
        payment_timeout_minutes: 0, cancel_rule_type: 'before_start', cancel_lead_minutes: 120,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '本院预约免在线预付，取消成功即无需退款。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 7. 杭州和睦家医疗中心（杭州市 / 宁波市） ====================
    {
      hospital_id: 'HOSP_HZ_HMJ',
      codePrefix: 'HMJ',
      hospital: {
        hospital_id: 'HOSP_HZ_HMJ',
        hospital_name: '杭州和睦家医疗中心',
        hospital_level: '未评级',
        introduction: '提供国际标准全科、儿科、妇产科、皮肤及口腔诊疗服务，支持护照、港澳台居民居住证等多证件实名核验与多语种服务。本院需预付挂号费，取消按医院规则比例退费。',
        contact_phone: '0571-88901234',
        hospital_type: 'private'
      },
      campuses: [
        { hospital_id: 'HOSP_HZ_HMJ', campus_id: 'CAMP_QJ', campus_name: '钱江新城院区', address: '浙江省杭州市上城区富春路701号', longitude: 120.214512, latitude: 30.246831, province: '浙江省', city: '杭州市', district: '上城区' },
        { hospital_id: 'HOSP_HZ_HMJ', campus_id: 'CAMP_NB', campus_name: '宁波分院区', address: '浙江省宁波市鄞州区宁穿路1800号', longitude: 121.622310, latitude: 29.868321, province: '浙江省', city: '宁波市', district: '鄞州区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_QJ', dept_id: 'DEPT_GP', count: 3 },
        { campus_id: 'CAMP_QJ', dept_id: 'DEPT_PED', count: 2 },
        { campus_id: 'CAMP_QJ', dept_id: 'DEPT_DERM', count: 2 },
        { campus_id: 'CAMP_QJ', dept_id: 'DEPT_DENTAL', count: 2 },
        { campus_id: 'CAMP_NB', dept_id: 'DEPT_GP', dept_override_id: 'DEPT_GP_NB', count: 2 },
        { campus_id: 'CAMP_NB', dept_id: 'DEPT_OBGYN', count: 2 },
        { campus_id: 'CAMP_NB', dept_id: 'DEPT_PED', dept_override_id: 'DEPT_PED_NB', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_GP', campus_id: 'CAMP_QJ', code: 'HMJ_D001', lic: 'LIC_ZJ_110330100001', name: '陈明远', title: '主任医师', fee: 200 },
        { dept_id: 'DEPT_GP', campus_id: 'CAMP_QJ', code: 'HMJ_D016', lic: 'LIC_ZJ_110330100016', name: '顾欣然', title: '副主任医师', fee: 160 },
        { dept_id: 'DEPT_PED', campus_id: 'CAMP_QJ', code: 'HMJ_D009', lic: 'LIC_ZJ_110330100009', name: '沈佳妮', title: '副主任医师', fee: 180 },
        { dept_id: 'DEPT_OBGYN', campus_id: 'CAMP_NB', code: 'HMJ_D010', lic: 'LIC_ZJ_110330100010', name: '张文博', title: '主任医师', fee: 220 }
      ],
      feeTier: { '主任医师': 220, '副主任医师': 180, '主治医师': 150 },
      need_prepay: true,
      booking_rule: {
        rule_id: 9003, hospital_id: 'HOSP_HZ_HMJ', version_no: 1, booking_days: 14,
        booking_restrictions: '国际标准预约制，需预付诊金并在10分钟内完成支付；就诊前60分钟以上可取消并按规则退还80%费用（扣除20%预约占号服务费）。',
        payment_timeout_minutes: 10, cancel_rule_type: 'before_start', cancel_lead_minutes: 60,
        refund_allowed: true, refund_ratio: 0.8,
        refund_conditions: '因患者个人原因在截止时间前取消的，按80%比例原路退回；医院停诊或挂号失败导致的异常退款全额退回。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'platform', late_cancel_as_violation: true,
        other_violation_rules: '超时取消计为一次违约记录（不计入爽约次数）。'
      }
    },

    // ==================== 8. 嘉兴美中宜和妇儿医院（嘉兴市） ====================
    {
      hospital_id: 'HOSP_JX_SL',
      codePrefix: 'JX',
      hospital: {
        hospital_id: 'HOSP_JX_SL',
        hospital_name: '嘉兴美中宜和妇儿医院',
        hospital_level: '二级专科',
        introduction: '专注妇产与儿科品质医疗服务的现代化专科医院，实行预约制一对一私密问诊，覆盖产前检查、妇科微创、儿童保健、儿科、皮肤及全科诊疗。本院需线上预付，就诊前1小时取消按90%比例原路退款。',
        contact_phone: '0573-82699999',
        hospital_type: 'private'
      },
      campuses: [
        { hospital_id: 'HOSP_JX_SL', campus_id: 'CAMP_NH', campus_name: '南湖院区', address: '浙江省嘉兴市南湖区中环南路2188号', longitude: 120.774512, latitude: 30.735890, province: '浙江省', city: '嘉兴市', district: '南湖区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_NH', dept_id: 'DEPT_OBGYN', count: 3 },
        { campus_id: 'CAMP_NH', dept_id: 'DEPT_PED', count: 3 },
        { campus_id: 'CAMP_NH', dept_id: 'DEPT_PED_CARE', count: 2 },
        { campus_id: 'CAMP_NH', dept_id: 'DEPT_GP', count: 2 },
        { campus_id: 'CAMP_NH', dept_id: 'DEPT_DERM', count: 2 },
        { campus_id: 'CAMP_NH', dept_id: 'DEPT_REHAB', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_OBGYN', campus_id: 'CAMP_NH', code: 'JX_D028', lic: 'LIC_ZJ_110330100028', name: '孟若琳', title: '副主任医师', fee: 120 },
        { dept_id: 'DEPT_PED', campus_id: 'CAMP_NH', code: 'JX_D029', lic: 'LIC_ZJ_110330100029', name: '邱明泽', title: '主治医师', fee: 100 }
      ],
      feeTier: { '主任医师': 150, '副主任医师': 120, '主治医师': 100 },
      need_prepay: true,
      booking_rule: {
        rule_id: 9008, hospital_id: 'HOSP_JX_SL', version_no: 1, booking_days: 14,
        booking_restrictions: '实行全预约就诊制，需预付挂号费并在10分钟内完成支付；就诊前60分钟以上取消按90%比例原路退款。',
        payment_timeout_minutes: 10, cancel_rule_type: 'before_start', cancel_lead_minutes: 60,
        refund_allowed: true, refund_ratio: 0.9,
        refund_conditions: '因个人原因在截止时间前取消的，按90%比例原路退回；医院停诊或挂号失败导致的异常退款全额退回。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 9. 湖州市中心医院（湖州市） ====================
    {
      hospital_id: 'HOSP_HZ_HUZ',
      codePrefix: 'HUZ',
      hospital: {
        hospital_id: 'HOSP_HZ_HUZ',
        hospital_name: '湖州市中心医院',
        hospital_level: '三级甲等',
        introduction: '浙北地区规模领先的三级甲等综合性公立医院，心血管内科、呼吸与危重症医学科、消化、骨科及妇产科综合实力突出。本院支持线上预付锁号，就诊前2小时可全额退款。',
        contact_phone: '0572-2023301',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_HZ_HUZ', campus_id: 'CAMP_SHBL', campus_name: '三环北路院区', address: '浙江省湖州市吴兴区三环北路1558号', longitude: 120.118245, latitude: 30.903612, province: '浙江省', city: '湖州市', district: '吴兴区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_SHBL', dept_id: 'DEPT_CARDIO', count: 2 },
        { campus_id: 'CAMP_SHBL', dept_id: 'DEPT_RESP', count: 2 },
        { campus_id: 'CAMP_SHBL', dept_id: 'DEPT_GASTRO', count: 2 },
        { campus_id: 'CAMP_SHBL', dept_id: 'DEPT_NEURO', count: 2 },
        { campus_id: 'CAMP_SHBL', dept_id: 'DEPT_ORTHO', count: 2 },
        { campus_id: 'CAMP_SHBL', dept_id: 'DEPT_SURG', count: 2 },
        { campus_id: 'CAMP_SHBL', dept_id: 'DEPT_OBGYN', count: 2 },
        { campus_id: 'CAMP_SHBL', dept_id: 'DEPT_PED', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_CARDIO', campus_id: 'CAMP_SHBL', code: 'HUZ_D030', lic: 'LIC_ZJ_110330100030', name: '沈国强', title: '主任医师', fee: 40 },
        { dept_id: 'DEPT_RESP', campus_id: 'CAMP_SHBL', code: 'HUZ_D031', lic: 'LIC_ZJ_110330100031', name: '钱雅婷', title: '副主任医师', fee: 25 }
      ],
      feeTier: { '主任医师': 40, '副主任医师': 25, '主治医师': 18 },
      need_prepay: true,
      booking_rule: {
        rule_id: 9009, hospital_id: 'HOSP_HZ_HUZ', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；需预付挂号费并在15分钟内完成支付；就诊前2小时以上可在线取消并原路全额退款。',
        payment_timeout_minutes: 15, cancel_rule_type: 'before_start', cancel_lead_minutes: 120,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '就诊开始前2小时以上取消退号，医院确认退号后按原路径全额退款。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 10. 绍兴市人民医院（绍兴市） ====================
    {
      hospital_id: 'HOSP_SX_RM',
      codePrefix: 'SX',
      hospital: {
        hospital_id: 'HOSP_SX_RM',
        hospital_name: '绍兴市人民医院',
        hospital_level: '三级甲等',
        introduction: '浙江大学绍兴医院，浙中东区域医疗中心，神经内科、骨科、心血管、内分泌及胸痛卒中中心建设成效显著。本院免线上预付，支持直接确认挂号后到院取号缴费。',
        contact_phone: '0575-88228888',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_SX_RM', campus_id: 'CAMP_YC', campus_name: '越城院区', address: '浙江省绍兴市越城区中兴北路568号', longitude: 120.585210, latitude: 30.009420, province: '浙江省', city: '绍兴市', district: '越城区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_YC', dept_id: 'DEPT_NEURO', count: 2 },
        { campus_id: 'CAMP_YC', dept_id: 'DEPT_ORTHO', count: 2 },
        { campus_id: 'CAMP_YC', dept_id: 'DEPT_CARDIO', count: 2 },
        { campus_id: 'CAMP_YC', dept_id: 'DEPT_ENDO', count: 2 },
        { campus_id: 'CAMP_YC', dept_id: 'DEPT_GASTRO', count: 2 },
        { campus_id: 'CAMP_YC', dept_id: 'DEPT_OPHTH', count: 2 },
        { campus_id: 'CAMP_YC', dept_id: 'DEPT_DERM', count: 2 },
        { campus_id: 'CAMP_YC', dept_id: 'DEPT_TCM', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_NEURO', campus_id: 'CAMP_YC', code: 'SX_D032', lic: 'LIC_ZJ_110330100032', name: '丁明哲', title: '主任医师', fee: 35 },
        { dept_id: 'DEPT_ORTHO', campus_id: 'CAMP_YC', code: 'SX_D033', lic: 'LIC_ZJ_110330100033', name: '范思齐', title: '副主任医师', fee: 25 }
      ],
      feeTier: { '主任医师': 35, '副主任医师': 25, '主治医师': 18 },
      need_prepay: false,
      booking_rule: {
        rule_id: 9010, hospital_id: 'HOSP_SX_RM', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；免线上预付，就诊当日到院取号缴费；就诊日零点前可免费取消。',
        payment_timeout_minutes: 0, cancel_rule_type: 'visit_day_start', cancel_lead_minutes: 0,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '本院预约免在线预付，取消成功即无需退款。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 11. 金华市中心医院（金华市） ====================
    {
      hospital_id: 'HOSP_JH_ZX',
      codePrefix: 'JH',
      hospital: {
        hospital_id: 'HOSP_JH_ZX',
        hospital_name: '金华市中心医院',
        hospital_level: '三级甲等',
        introduction: '浙中地区百年名院、三级甲等综合公立医院，消化内科、妇产科、普通外科、骨科与心血管学科实力位居省内地市级医院前列。本院支持线上预付锁号。',
        contact_phone: '0579-82552888',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_JH_ZX', campus_id: 'CAMP_RMDL', campus_name: '人民东路院区', address: '浙江省金华市婺城区人民东路365号', longitude: 119.655812, latitude: 29.106234, province: '浙江省', city: '金华市', district: '婺城区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_RMDL', dept_id: 'DEPT_GASTRO', count: 2 },
        { campus_id: 'CAMP_RMDL', dept_id: 'DEPT_OBGYN', count: 2 },
        { campus_id: 'CAMP_RMDL', dept_id: 'DEPT_SURG', count: 2 },
        { campus_id: 'CAMP_RMDL', dept_id: 'DEPT_CARDIO', count: 2 },
        { campus_id: 'CAMP_RMDL', dept_id: 'DEPT_RESP', count: 2 },
        { campus_id: 'CAMP_RMDL', dept_id: 'DEPT_ORTHO', count: 2 },
        { campus_id: 'CAMP_RMDL', dept_id: 'DEPT_PED', count: 2 },
        { campus_id: 'CAMP_RMDL', dept_id: 'DEPT_ENT', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_GASTRO', campus_id: 'CAMP_RMDL', code: 'JH_D034', lic: 'LIC_ZJ_110330100034', name: '严立新', title: '主任医师', fee: 35 },
        { dept_id: 'DEPT_OBGYN', campus_id: 'CAMP_RMDL', code: 'JH_D035', lic: 'LIC_ZJ_110330100035', name: '曹静雯', title: '副主任医师', fee: 25 }
      ],
      feeTier: { '主任医师': 35, '副主任医师': 25, '主治医师': 18 },
      need_prepay: true,
      booking_rule: {
        rule_id: 9011, hospital_id: 'HOSP_JH_ZX', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；需预付挂号费并在15分钟内完成支付；就诊前2小时以上可在线取消并全额退款。',
        payment_timeout_minutes: 15, cancel_rule_type: 'before_start', cancel_lead_minutes: 120,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '就诊开始前2小时以上取消退号，医院确认退号后按原路径全额退回。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 12. 衢州市人民医院（衢州市） ====================
    {
      hospital_id: 'HOSP_QZ_RM',
      codePrefix: 'QZ',
      hospital: {
        hospital_id: 'HOSP_QZ_RM',
        hospital_name: '衢州市人民医院',
        hospital_level: '三级甲等',
        introduction: '四省边际中心医院，三级甲等综合性公立医院，呼吸内科、耳鼻咽喉科、心血管、消化与骨科在浙西地区享有盛誉。本院免线上预付，支持直接确认挂号到院缴费。',
        contact_phone: '0570-3055000',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_QZ_RM', campus_id: 'CAMP_SSBJ', campus_name: '四省边际中心院区', address: '浙江省衢州市柯城区闽江大道100号', longitude: 118.859412, latitude: 28.970125, province: '浙江省', city: '衢州市', district: '柯城区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_SSBJ', dept_id: 'DEPT_RESP', count: 2 },
        { campus_id: 'CAMP_SSBJ', dept_id: 'DEPT_ENT', count: 2 },
        { campus_id: 'CAMP_SSBJ', dept_id: 'DEPT_CARDIO', count: 2 },
        { campus_id: 'CAMP_SSBJ', dept_id: 'DEPT_GASTRO', count: 2 },
        { campus_id: 'CAMP_SSBJ', dept_id: 'DEPT_ORTHO', count: 2 },
        { campus_id: 'CAMP_SSBJ', dept_id: 'DEPT_ENDO', count: 2 },
        { campus_id: 'CAMP_SSBJ', dept_id: 'DEPT_OBGYN', count: 2 },
        { campus_id: 'CAMP_SSBJ', dept_id: 'DEPT_DERM', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_RESP', campus_id: 'CAMP_SSBJ', code: 'QZ_D036', lic: 'LIC_ZJ_110330100036', name: '姜文涛', title: '副主任医师', fee: 25 },
        { dept_id: 'DEPT_ENT', campus_id: 'CAMP_SSBJ', code: 'QZ_D037', lic: 'LIC_ZJ_110330100037', name: '袁若曦', title: '主治医师', fee: 18 }
      ],
      feeTier: { '主任医师': 35, '副主任医师': 25, '主治医师': 18 },
      need_prepay: false,
      booking_rule: {
        rule_id: 9012, hospital_id: 'HOSP_QZ_RM', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；免线上预付，医院确认挂号后就诊当日到院缴费；就诊前2小时可免费取消。',
        payment_timeout_minutes: 0, cancel_rule_type: 'before_start', cancel_lead_minutes: 120,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '本院预约免在线预付，取消成功即无需退款。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 13. 舟山医院（舟山市） ====================
    {
      hospital_id: 'HOSP_ZS_YY',
      codePrefix: 'ZS',
      hospital: {
        hospital_id: 'HOSP_ZS_YY',
        hospital_name: '舟山医院',
        hospital_level: '三级甲等',
        introduction: '舟山群岛新区大型三级甲等综合公立医院，皮肤科、全科医学科、呼吸、消化及海岛特色慢病管理服务覆盖全市各岛。本院支持线上预付锁号，就诊前2小时可全额退款。',
        contact_phone: '0580-2292555',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_ZS_YY', campus_id: 'CAMP_DH', campus_name: '临城院区', address: '浙江省舟山市定海区临城街道定沈路739号', longitude: 122.207216, latitude: 29.985295, province: '浙江省', city: '舟山市', district: '定海区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_DH', dept_id: 'DEPT_DERM', count: 2 },
        { campus_id: 'CAMP_DH', dept_id: 'DEPT_GP', count: 2 },
        { campus_id: 'CAMP_DH', dept_id: 'DEPT_CARDIO', count: 2 },
        { campus_id: 'CAMP_DH', dept_id: 'DEPT_RESP', count: 2 },
        { campus_id: 'CAMP_DH', dept_id: 'DEPT_GASTRO', count: 2 },
        { campus_id: 'CAMP_DH', dept_id: 'DEPT_OPHTH', count: 2 },
        { campus_id: 'CAMP_DH', dept_id: 'DEPT_ORTHO', count: 2 },
        { campus_id: 'CAMP_DH', dept_id: 'DEPT_DENTAL', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_DERM', campus_id: 'CAMP_DH', code: 'ZS_D038', lic: 'LIC_ZJ_110330100038', name: '施海峰', title: '主任医师', fee: 35 },
        { dept_id: 'DEPT_GP', campus_id: 'CAMP_DH', code: 'ZS_D039', lic: 'LIC_ZJ_110330100039', name: '莫嘉怡', title: '副主任医师', fee: 20 }
      ],
      feeTier: { '主任医师': 35, '副主任医师': 25, '主治医师': 18 },
      need_prepay: true,
      booking_rule: {
        rule_id: 9013, hospital_id: 'HOSP_ZS_YY', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；需预付挂号费并在15分钟内完成支付；就诊前2小时以上可在线取消并原路全额退款。',
        payment_timeout_minutes: 15, cancel_rule_type: 'before_start', cancel_lead_minutes: 120,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '就诊开始前2小时以上取消退号，医院确认退号后按原路径全额退回。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 14. 浙江省台州医院（台州市） ====================
    {
      hospital_id: 'HOSP_TZ_YY',
      codePrefix: 'TZ',
      hospital: {
        hospital_id: 'HOSP_TZ_YY',
        hospital_name: '浙江省台州医院',
        hospital_level: '三级甲等',
        introduction: '百年恩泽名院，全国知名三级甲等综合性公立医院，骨科、心血管内科、儿科、普外科及消化内科综合诊疗能力位居全省前列。本院支持线上预付锁号，就诊前2小时可全额退款。',
        contact_phone: '0576-85199888',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_TZ_YY', campus_id: 'CAMP_TZ_D', campus_name: '东院区', address: '浙江省台州市临海市大洋街道东海大道东段599号', longitude: 121.178210, latitude: 28.859420, province: '浙江省', city: '台州市', district: '临海市' },
        { hospital_id: 'HOSP_TZ_YY', campus_id: 'CAMP_TZ_EZ', campus_name: '恩泽院区', address: '浙江省台州市路桥区桐阳路1号', longitude: 121.374512, latitude: 28.589120, province: '浙江省', city: '台州市', district: '路桥区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_TZ_D', dept_id: 'DEPT_ORTHO', count: 2 },
        { campus_id: 'CAMP_TZ_D', dept_id: 'DEPT_CARDIO', count: 3 },
        { campus_id: 'CAMP_TZ_D', dept_id: 'DEPT_GASTRO', count: 2 },
        { campus_id: 'CAMP_TZ_D', dept_id: 'DEPT_SURG', count: 2 },
        { campus_id: 'CAMP_TZ_D', dept_id: 'DEPT_NEURO', count: 2 },
        { campus_id: 'CAMP_TZ_EZ', dept_id: 'DEPT_PED', count: 2 },
        { campus_id: 'CAMP_TZ_EZ', dept_id: 'DEPT_OBGYN', count: 2 },
        { campus_id: 'CAMP_TZ_EZ', dept_id: 'DEPT_RESP', count: 2 },
        { campus_id: 'CAMP_TZ_EZ', dept_id: 'DEPT_URO', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_ORTHO', campus_id: 'CAMP_TZ_D', code: 'TZ_D040', lic: 'LIC_ZJ_110330100040', name: '洪志远', title: '主任医师', fee: 40 },
        { dept_id: 'DEPT_CARDIO', campus_id: 'CAMP_TZ_D', code: 'TZ_D001', lic: 'LIC_ZJ_110330100001', name: '陈明远', title: '主任医师', fee: 60 },
        { dept_id: 'DEPT_PED', campus_id: 'CAMP_TZ_EZ', code: 'TZ_D041', lic: 'LIC_ZJ_110330100041', name: '陶佳敏', title: '副主任医师', fee: 25 }
      ],
      feeTier: { '主任医师': 40, '副主任医师': 25, '主治医师': 18 },
      need_prepay: true,
      booking_rule: {
        rule_id: 9014, hospital_id: 'HOSP_TZ_YY', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；需预付挂号费并在15分钟内完成支付；就诊前2小时以上可在线取消并原路全额退款。',
        payment_timeout_minutes: 15, cancel_rule_type: 'before_start', cancel_lead_minutes: 120,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '就诊开始前2小时以上取消退号，医院确认退号后按原路径全额退回。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    },

    // ==================== 15. 丽水市中心医院（丽水市） ====================
    {
      hospital_id: 'HOSP_LS_ZX',
      codePrefix: 'LS',
      hospital: {
        hospital_id: 'HOSP_LS_ZX',
        hospital_name: '丽水市中心医院',
        hospital_level: '三级甲等',
        introduction: '浙西南区域医疗中心，三级甲等综合性公立医院，内分泌代谢科、口腔医学科、心血管、康复与中医诊疗技术领先。本院免线上预付，支持直接确认挂号到院缴费。',
        contact_phone: '0578-2285111',
        hospital_type: 'public'
      },
      campuses: [
        { hospital_id: 'HOSP_LS_ZX', campus_id: 'CAMP_KCL', campus_name: '括苍路院区', address: '浙江省丽水市莲都区括苍路289号', longitude: 119.933418, latitude: 28.458125, province: '浙江省', city: '丽水市', district: '莲都区' }
      ],
      deptPlan: [
        { campus_id: 'CAMP_KCL', dept_id: 'DEPT_ENDO', count: 2 },
        { campus_id: 'CAMP_KCL', dept_id: 'DEPT_DENTAL', count: 2 },
        { campus_id: 'CAMP_KCL', dept_id: 'DEPT_CARDIO', count: 2 },
        { campus_id: 'CAMP_KCL', dept_id: 'DEPT_RESP', count: 2 },
        { campus_id: 'CAMP_KCL', dept_id: 'DEPT_GASTRO', count: 2 },
        { campus_id: 'CAMP_KCL', dept_id: 'DEPT_ORTHO', count: 2 },
        { campus_id: 'CAMP_KCL', dept_id: 'DEPT_REHAB', count: 2 },
        { campus_id: 'CAMP_KCL', dept_id: 'DEPT_TCM', count: 2 }
      ],
      pinnedDoctors: [
        { dept_id: 'DEPT_ENDO', campus_id: 'CAMP_KCL', code: 'LS_D042', lic: 'LIC_ZJ_110330100042', name: '雷振东', title: '主任医师', fee: 35 },
        { dept_id: 'DEPT_DENTAL', campus_id: 'CAMP_KCL', code: 'LS_D043', lic: 'LIC_ZJ_110330100043', name: '祝清妍', title: '副主任医师', fee: 20 }
      ],
      feeTier: { '主任医师': 35, '副主任医师': 22, '主治医师': 15 },
      need_prepay: false,
      booking_rule: {
        rule_id: 9015, hospital_id: 'HOSP_LS_ZX', version_no: 1, booking_days: 14,
        booking_restrictions: '支持提前14天预约；免线上预付，医院确认挂号后就诊当日到院缴费；就诊前2小时可免费取消。',
        payment_timeout_minutes: 0, cancel_rule_type: 'before_start', cancel_lead_minutes: 120,
        refund_allowed: true, refund_ratio: 1.0,
        refund_conditions: '本院预约免在线预付，取消成功即无需退款。',
        effective_at: '2026-01-01T00:00:00.000Z', no_show_limit: 3, no_show_window_days: 180,
        blacklist_duration_days: 30, no_show_scope: 'hospital', late_cancel_as_violation: false,
        other_violation_rules: null
      }
    }
  ];

  // 自动组装每家医院完整的科室、医生档案与互补排班模板
  let autoLicenseSeq = 100; // LIC_ZJ_110330100100 起，绝不与 0001~0043 冲突
  let namePoolIdx = 0;
  const usedNames = new Set([
    '陈明远', '陆嘉诚', '林静怡', '周凯文', '苏婉清', '许志强', '宋建军', '韩哲宇',
    '吴佩珊', '方明辉', '郑浩然', '何晓琳', '叶知秋', '徐致远', '唐诗韵', '魏国栋',
    '谢思敏', '程子昂', '高语桐', '沈佳妮', '梁振宇', '潘梦琪', '蒋书航', '卢锦程',
    '傅安宁', '顾欣然', '张文博', '孟若琳', '邱明泽', '沈国强', '钱雅婷', '丁明哲',
    '范思齐', '严立新', '曹静雯', '姜文涛', '袁若曦', '施海峰', '莫嘉怡', '洪志远',
    '陶佳敏', '雷振东', '祝清妍'
  ]);

  function nextUniqueName() {
    while (namePoolIdx < DOCTOR_NAME_POOL.length) {
      const candidate = DOCTOR_NAME_POOL[namePoolIdx++];
      if (!usedNames.has(candidate)) {
        usedNames.add(candidate);
        return candidate;
      }
    }
    const surnames = ['周', '吴', '郑', '王', '冯', '陈', '褚', '卫', '蒋', '沈', '韩', '杨', '朱', '秦', '许', '何', '吕', '施', '张', '孔'];
    const given = ['明轩', '清妍', '知行', '婉清', '致远', '舒雅', '承志', '若曦', '浩然', '静姝', '嘉佑', '语桐'];
    for (const s of surnames) {
      for (const g of given) {
        const c = s + g;
        if (!usedNames.has(c)) {
          usedNames.add(c);
          return c;
        }
      }
    }
    return `林医生${autoLicenseSeq}`;
  }

  const TITLES = ['主任医师', '副主任医师', '主治医师'];
  const hospitalCatalogs = [];

  for (const cfg of hospitalConfigs) {
    const campusNameMap = {};
    cfg.campuses.forEach(c => { campusNameMap[c.campus_id] = c.campus_name.replace(/院区$/, ''); });

    const departments = [];
    const his_doctors = [];
    const schedule_templates = [];
    let autoCodeIdx = 100;

    for (const dp of cfg.deptPlan) {
      const lib = DEPT_LIBRARY[dp.dept_id];
      const realDeptId = dp.dept_override_id || dp.dept_id;
      departments.push({
        hospital_id: cfg.hospital_id,
        campus_id: dp.campus_id,
        department_id: realDeptId,
        department_name: lib.name,
        introduction: lib.intro
      });

      // 找出该院区该科室已指定的资深专家
      const pinned = (cfg.pinnedDoctors || []).filter(
        p => p.campus_id === dp.campus_id && p.dept_id === realDeptId
      );

      const deptDoctors = [];
      pinned.forEach((p, idx) => {
        const spec = lib.specialties[idx % lib.specialties.length];
        const bio = lib.bios[idx % lib.bios.length];
        deptDoctors.push({
          hospital_id: cfg.hospital_id,
          his_doctor_code: p.code,
          license_no: p.lic,
          doctor_name: p.name,
          professional_title: p.title,
          specialty: spec,
          introduction: bio,
          _fee: p.fee || cfg.feeTier[p.title] || 30
        });
      });

      // 补齐该科室至目标医生人数（2~3位），职称梯次合理（主任/副主任/主治）
      while (deptDoctors.length < dp.count) {
        const idx = deptDoctors.length;
        const title = TITLES[idx % TITLES.length];
        const licNum = String(autoLicenseSeq++).padStart(4, '0');
        const codeNum = String(autoCodeIdx++);
        const docName = nextUniqueName();
        deptDoctors.push({
          hospital_id: cfg.hospital_id,
          his_doctor_code: `${cfg.codePrefix}_D${codeNum}`,
          license_no: `LIC_ZJ_11033010${licNum}`,
          doctor_name: docName,
          professional_title: title,
          specialty: lib.specialties[idx % lib.specialties.length],
          introduction: lib.bios[idx % lib.bios.length],
          _fee: cfg.feeTier[title] || 25
        });
      }

      const campShort = campusNameMap[dp.campus_id] || '门诊';
      deptDoctors.forEach((doc, idx) => {
        const { _fee, ...cleanDoc } = doc;
        his_doctors.push(cleanDoc);
        const roomNo = lib.floor * 100 + ((departments.length * 3 + idx) % 28) + 1;
        // 科室内部医生错峰出诊：doc 0 覆盖偶/周日，doc 1 覆盖奇/周六，doc 2 覆盖一三五，保证14天每天该科室均有号源
        const daysPattern = idx === 0 ? [0, 2, 4, 6] : (idx === 1 ? [1, 3, 5, 6] : [0, 1, 3, 5]);
        const slotMode = idx === 0 ? 'AM_MOST' : (idx === 1 ? 'PM_MOST' : 'ALT');
        schedule_templates.push({
          campus_id: dp.campus_id,
          department_id: realDeptId,
          his_doctor_code: doc.his_doctor_code,
          room_name: `${campShort}门诊${lib.floor}楼 ${roomNo}诊室`,
          fee: _fee,
          total: cfg.hospital.hospital_type === 'private' ? 12 : (doc.professional_title === '主任医师' ? 18 : 24),
          need_prepay: cfg.need_prepay,
          daysMod: daysPattern,
          slotMode
        });
      });
    }

    hospitalCatalogs.push({
      hospital_id: cfg.hospital_id,
      hospital: cfg.hospital,
      campuses: cfg.campuses,
      departments,
      his_doctors,
      booking_rule: cfg.booking_rule,
      schedule_templates,
      updated_at: nowIso
    });
  }

  // 生成未来14天排班号源池（支持按指定 hospitalIds 局部生成以支持分片高速同步）
  function buildSchedulesForHospitals(targetHospitalIds) {
    const filterSet = targetHospitalIds && targetHospitalIds.length ? new Set(targetHospitalIds) : null;
    const schedules = [];
    const slots = [
      { code: 'AM', start_time: '08:00:00', end_time: '12:00:00' },
      { code: 'PM', start_time: '13:30:00', end_time: '17:30:00' }
    ];
    let tplGlobalIdx = 0;

    for (const hc of hospitalCatalogs) {
      const includeThis = !filterSet || filterSet.has(hc.hospital_id);
      for (const tpl of hc.schedule_templates) {
        const tIdx = tplGlobalIdx++;
        if (!includeThis) continue;
        for (let offset = 0; offset < 14; offset++) {
          if (!tpl.daysMod.includes(offset % 7)) continue;
          const visitDate = addDays(today, offset);
          const dateCompact = visitDate.replace(/-/g, '');
          // 每位医生每个出诊日排 1 个半天（首席热门专家隔日排全天），既贴合真实医院出诊节奏，又确保全科室14天每天有号
          const chosenSlots = (tIdx % 5 === 0 && offset % 4 === 0)
            ? slots
            : [slots[(offset + tIdx) % 2]];
          for (let sIdx = 0; sIdx < chosenSlots.length; sIdx++) {
            const slot = chosenSlots[sIdx];
            const scheduleId = `SCH_${tpl.his_doctor_code}_${dateCompact}_${slot.code}`;
            let sourceStatus = 'available';
            let remaining = Math.max(2, tpl.total - ((offset * 3 + tIdx * 2 + sIdx * 5) % (tpl.total - 1)));
            if (offset === 1 && tIdx === 0 && slot.code === 'PM') {
              remaining = 0;
            } else if (offset === 3 && tIdx === 2 && slot.code === 'AM') {
              sourceStatus = 'stopped';
              remaining = 0;
            }
            schedules.push({
              hospital_id: hc.hospital_id,
              schedule_id: scheduleId,
              his_doctor_code: tpl.his_doctor_code,
              campus_id: tpl.campus_id,
              department_id: tpl.department_id,
              visit_date: visitDate,
              start_time: slot.start_time,
              end_time: slot.end_time,
              room_name: tpl.room_name,
              registration_fee: tpl.fee,
              total_count: tpl.total,
              remaining_count: remaining,
              need_prepay: tpl.need_prepay,
              source_status: sourceStatus,
              synced_at: nowIso
            });
          }
        }
      }
    }
    return schedules;
  }

  return {
    hospitalCatalogs,
    schedules: buildSchedulesForHospitals(null),
    buildSchedulesForHospitals
  };
}

module.exports = {
  buildMockHisMasterData
};
